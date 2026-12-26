#!/usr/bin/env python3
"""Collect public SEC EDGAR investment disclosures for PeachInvestor.

The collector runs in GitHub Actions. It publishes static JSON only; the
TeamPeach visitor's browser performs search, filtering and comparisons.
No SEC API key, database, Worker or application server is required.
"""

from __future__ import annotations

import argparse
import csv
from collections import defaultdict
import datetime as dt
import io
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

USER_AGENT = "TeamPeach PeachInvestor research contact@teampeach.org"
SEC_CURRENT_URL = "https://www.sec.gov/cgi-bin/browse-edgar"
SEC_ARCHIVES = "https://www.sec.gov/Archives/edgar/data"
SCHEMA_VERSION = 1
MAX_ACTIVITIES = 1200
MAX_INVESTORS = 2500
MAX_HOLDINGS_PER_PORTFOLIO = 25000
SECURITY_INDEX_VERSION = 2
REQUEST_INTERVAL_SECONDS = 0.13
_LAST_REQUEST_AT = 0.0

FORM_ACTIONS = {
    "P": "Open-market purchase",
    "S": "Open-market sale",
    "A": "Grant or award",
    "M": "Option exercise or conversion",
    "G": "Gift",
    "F": "Tax withholding or payment",
    "D": "Disposition to issuer",
    "C": "Conversion",
    "X": "Exercise of in-the-money derivative",
    "J": "Other transaction",
    "K": "Equity swap or similar transaction",
}


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].split(":")[-1]


def child_text(node: ET.Element | None, wanted: str) -> str:
    if node is None:
        return ""
    for child in node.iter():
        if local_name(child.tag) == wanted and child.text:
            return child.text.strip()
    return ""


def field_value(node: ET.Element | None, wanted: str) -> str:
    """Read a SEC XML value element, supporting text and nested <value> layouts."""
    if node is None:
        return ""
    for field in node.iter():
        if local_name(field.tag) != wanted:
            continue
        for child in list(field):
            if local_name(child.tag) == "value" and child.text:
                return child.text.strip()
        if field.text and field.text.strip():
            return field.text.strip()
    return ""


def parse_number(value: str) -> float | None:
    value = (value or "").strip().replace(",", "")
    if not value:
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def clean_text(value: str, limit: int = 300) -> str:
    value = re.sub(r"\s+", " ", html.unescape(value or "")).strip()
    return value[:limit]


def sec_get(url: str, *, accept: str = "*/*") -> bytes:
    global _LAST_REQUEST_AT
    delay = REQUEST_INTERVAL_SECONDS - (time.monotonic() - _LAST_REQUEST_AT)
    if delay > 0:
        time.sleep(delay)
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": accept,
            "Host": "www.sec.gov" if "sec.gov" in urllib.parse.urlparse(url).netloc else urllib.parse.urlparse(url).netloc,
        },
    )
    _LAST_REQUEST_AT = time.monotonic()
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read()
        except urllib.error.HTTPError as exc:
            if exc.code not in (403, 408, 429, 500, 502, 503, 504) or attempt == 3:
                raise
            time.sleep(min(8, 1.5 ** (attempt + 1)))
        except (urllib.error.URLError, TimeoutError):
            if attempt == 3:
                raise
            time.sleep(min(8, 1.5 ** (attempt + 1)))
    raise RuntimeError("SEC request failed after retries")


def feed_url(form_type: str, owner: str = "include", start: int = 0, count: int = 100) -> str:
    query = urllib.parse.urlencode({
        "action": "getcurrent",
        "type": form_type,
        "company": "",
        "dateb": "",
        "owner": owner,
        "start": start,
        "count": count,
        "output": "atom",
    })
    return SEC_CURRENT_URL + "?" + query


def parse_atom_feed(payload: bytes | str) -> list[dict[str, Any]]:
    root = ET.fromstring(payload)
    entries: list[dict[str, Any]] = []
    for entry in root.iter():
        if local_name(entry.tag) != "entry":
            continue
        values = {local_name(child.tag): child for child in list(entry)}
        title = clean_text(" ".join(values.get("title", ET.Element("x")).itertext()), 500)
        summary_node = values.get("summary")
        summary = clean_text(" ".join(summary_node.itertext()) if summary_node is not None else "", 1000)
        href = ""
        for child in list(entry):
            if local_name(child.tag) == "link":
                href = child.attrib.get("href", "")
                if href:
                    break
        identifier = child_text(entry, "id")
        combined = " ".join((href, identifier, title, summary))
        accession_match = re.search(r"/(\d{1,10})/(\d{18})(?:/|[-?])", combined)
        accession = accession_match.group(2) if accession_match else ""
        cik = str(int(accession_match.group(1))) if accession_match else ""
        if not accession:
            dash_match = re.search(r"(\d{10})-(\d{2})-(\d{6})", combined)
            if dash_match:
                accession = "".join(dash_match.groups())
                cik = str(int(dash_match.group(1)))
        form_match = re.match(r"^([A-Za-z0-9 /-]+?)\s+-\s+", title)
        form = clean_text(form_match.group(1) if form_match else "", 40).upper()
        company = title.split(" - ", 1)[1] if " - " in title else title
        company = re.sub(r"\s*\(\d{10}\).*?$", "", company).strip()
        company = re.sub(r"\s*\((?:Filer|Issuer|Subject|Reporting|Filed By).*?$", "", company, flags=re.I).strip()
        filed_match = re.search(r"Filed\s*:\s*(\d{4}-\d{2}-\d{2})", summary, re.I)
        filed_at = filed_match.group(1) if filed_match else ""
        if not filed_at:
            filed_at = child_text(entry, "updated") or child_text(entry, "published")
            filed_at = filed_at[:10]
        if not accession or not cik or not form:
            continue
        accession_dashed = accession[:10] + "-" + accession[10:12] + "-" + accession[12:]
        cik_padded_path = str(int(cik))
        filing_base = f"{SEC_ARCHIVES}/{cik_padded_path}/{accession}"
        filing_url = href if href.startswith("https://www.sec.gov/") else filing_base + "/" + accession_dashed + "-index.htm"
        entries.append({
            "accession": accession_dashed,
            "accessionNoDash": accession,
            "cik": cik,
            "form": form,
            "company": clean_text(company, 250) or "SEC filer",
            "filedAt": filed_at,
            "filingUrl": filing_url,
            "filingBase": filing_base,
        })
    return entries


def fetch_feed(form_type: str, owner: str = "include", pages: int = 1) -> list[dict[str, Any]]:
    all_entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    for page in range(pages):
        url = feed_url(form_type, owner=owner, start=page * 100, count=100)
        try:
            payload = sec_get(url, accept="application/atom+xml,application/xml")
            entries = parse_atom_feed(payload)
        except Exception as exc:
            if page == 0:
                raise
            break
        if not entries:
            break
        for item in entries:
            if item["accession"] not in seen:
                seen.add(item["accession"])
                all_entries.append(item)
        if len(entries) < 100:
            break
    return all_entries


def archive_items(filing: dict[str, Any]) -> list[dict[str, Any]]:
    url = filing["filingBase"] + "/index.json"
    data = json.loads(sec_get(url, accept="application/json"))
    items = data.get("directory", {}).get("item", [])
    return [item for item in items if isinstance(item, dict) and item.get("name")]


def document_url(filing: dict[str, Any], name: str) -> str:
    return filing["filingBase"] + "/" + urllib.parse.quote(name, safe="._-")


def filing_document_candidates(items: list[dict[str, Any]], form: str) -> list[dict[str, Any]]:
    candidates = []
    for item in items:
        name = str(item.get("name", ""))
        lower = name.lower()
        if not lower.endswith((".xml", ".htm", ".html", ".txt")):
            continue
        if lower.endswith((".xsd", ".xmls")):
            continue
        try:
            size = int(item.get("size", 0) or 0)
        except (ValueError, TypeError):
            size = 0
        if size and size > 12_000_000:
            continue
        score = 0
        if form.startswith("13F"):
            if "information" in lower or "infotable" in lower or "info_table" in lower:
                score += 8
            if "cover" in lower or "primary" in lower or "13f" in lower:
                score += 3
            if "index" in lower or "complete" in lower:
                score -= 5
        else:
            if "ownership" in lower or "form4" in lower or "doc4" in lower:
                score += 8
            if lower.endswith(".xml"):
                score += 3
        candidates.append((score, size, item))
    candidates.sort(key=lambda value: (-value[0], value[1] if value[1] else 99_999_999, value[2].get("name", "")))
    return [value[2] for value in candidates]


def parse_form4_xml(payload: bytes | str, filing: dict[str, Any]) -> dict[str, Any] | None:
    root = ET.fromstring(payload)
    if local_name(root.tag) != "ownershipDocument":
        return None
    issuer = next((node for node in root.iter() if local_name(node.tag) == "issuer"), None)
    issuer_name = child_text(issuer, "issuerName") or filing.get("company") or "Company not stated"
    symbol = child_text(issuer, "issuerTradingSymbol").upper()
    owner_names: list[str] = []
    owner_ciks: list[str] = []
    for owner in root.iter():
        if local_name(owner.tag) != "reportingOwner":
            continue
        owner_id = next((node for node in list(owner) if local_name(node.tag) == "reportingOwnerId"), None)
        name = child_text(owner_id, "rptOwnerName")
        cik = child_text(owner_id, "rptOwnerCik")
        if name and name not in owner_names:
            owner_names.append(name)
        if cik and cik not in owner_ciks:
            owner_ciks.append(cik)
    transactions: list[dict[str, Any]] = []
    for node in root.iter():
        kind = local_name(node.tag)
        if kind not in ("nonDerivativeTransaction", "derivativeTransaction"):
            continue
        security = field_value(node, "securityTitle")
        code = field_value(node, "transactionCode").upper()
        date = field_value(node, "transactionDate")
        shares = parse_number(field_value(node, "transactionShares"))
        price = parse_number(field_value(node, "transactionPricePerShare"))
        post_shares = parse_number(field_value(node, "sharesOwnedFollowingTransaction"))
        direct = field_value(node, "directOrIndirectOwnership")
        value_usd = round(shares * price, 2) if shares is not None and price is not None else None
        transactions.append({
            "security": clean_text(security, 120),
            "code": code,
            "action": FORM_ACTIONS.get(code, "Reported transaction" if code else "Transaction"),
            "date": date,
            "shares": shares,
            "price": price,
            "valueUsd": value_usd,
            "sharesAfter": post_shares,
            "ownership": direct,
            "derivative": kind == "derivativeTransaction",
        })
    transactions.sort(key=lambda item: item.get("date", ""), reverse=True)
    return {
        "issuerName": clean_text(issuer_name, 200),
        "symbol": symbol,
        "ownerName": clean_text(", ".join(owner_names), 220),
        "ownerCik": ",".join(owner_ciks),
        "transactions": transactions[:50],
    }


def extract_report_period(payload: bytes | str) -> str:
    text = payload.decode("utf-8", "ignore") if isinstance(payload, bytes) else payload
    match = re.search(
        r"<(?:[A-Za-z0-9_]+:)?reportCalendarOrQuarter\b[^>]*>\s*(\d{4}-\d{2}-\d{2})",
        text,
        re.I,
    )
    if match:
        return match.group(1)
    match = re.search(r"REPORT\s+CALENDAR\s+OR\s+QUARTER\s*</[^>]+>\s*<[^>]+>\s*(\d{4}-\d{2}-\d{2})", text, re.I)
    return match.group(1) if match else ""


def parse_13f_xml(payload: bytes | str) -> tuple[list[dict[str, Any]], str]:
    root = ET.fromstring(payload)
    holdings: list[dict[str, Any]] = []
    report_period = extract_report_period(payload)
    for node in root.iter():
        if local_name(node.tag) != "infoTable":
            continue
        issuer = child_text(node, "nameOfIssuer")
        cusip = child_text(node, "cusip")
        title = child_text(node, "titleOfClass")
        raw_value = parse_number(child_text(node, "value"))
        shares = parse_number(child_text(node, "sshPrnamt"))
        share_type = child_text(node, "sshPrnamtType")
        put_call = child_text(node, "putCall")
        if not issuer and not cusip:
            continue
        value_usd = round(raw_value) if raw_value is not None else None
        holdings.append({
            "issuer": clean_text(issuer, 180),
            "titleOfClass": clean_text(title, 100),
            "cusip": clean_text(cusip, 20),
            "shares": shares,
            "shareType": share_type,
            "valueUsd": value_usd,
            "putCall": put_call,
        })
        if len(holdings) >= MAX_HOLDINGS_PER_PORTFOLIO:
            break
    return holdings, report_period


def parse_13f_portfolio(filing: dict[str, Any], investor_name: str) -> dict[str, Any] | None:
    items = archive_items(filing)
    candidates = filing_document_candidates(items, filing["form"])
    holdings: list[dict[str, Any]] = []
    report_period = ""
    for item in candidates:
        name = str(item.get("name", ""))
        if not name.lower().endswith(".xml"):
            continue
        payload = sec_get(document_url(filing, name), accept="application/xml,text/xml,*/*")
        try:
            parsed, period = parse_13f_xml(payload)
        except ET.ParseError:
            continue
        if parsed:
            holdings = parsed
            report_period = period or report_period
            break
    if not holdings:
        return None
    if not report_period:
        for item in candidates:
            name = str(item.get("name", ""))
            if not name.lower().endswith((".xml", ".htm", ".html", ".txt")):
                continue
            payload = sec_get(document_url(filing, name), accept="application/xml,text/html,text/plain,*/*")
            report_period = extract_report_period(payload)
            if report_period:
                break
    total_value = sum(number for number in (item["valueUsd"] for item in holdings) if number is not None)
    return {
        "schemaVersion": SCHEMA_VERSION,
        "valueUnits": "USD",
        "cik": filing["cik"],
        "investorName": clean_text(investor_name or filing.get("company") or "Institutional manager", 200),
        "accession": filing["accession"],
        "form": filing["form"],
        "filedAt": filing.get("filedAt", ""),
        "reportPeriod": report_period or None,
        "filingUrl": filing["filingUrl"],
        "portfolioValueUsd": round(total_value),
        "holdingsCount": len(holdings),
        "holdingsTruncated": len(holdings) >= MAX_HOLDINGS_PER_PORTFOLIO,
        "holdings": holdings,
    }


def make_activity(filing: dict[str, Any], kind: str) -> dict[str, Any]:
    return {
        "kind": kind,
        "form": filing["form"],
        "company": filing.get("company") or "SEC filer",
        "filerName": filing.get("company") or "SEC filer",
        "cik": filing.get("cik", ""),
        "accession": filing.get("accession", ""),
        "filedAt": filing.get("filedAt", ""),
        "filingUrl": filing.get("filingUrl", ""),
        "transactions": [],
    }


def load_existing(output: Path) -> dict[str, Any]:
    path = output / "index.json"
    if not path.exists():
        return {
            "schemaVersion": SCHEMA_VERSION,
            "source": "SEC EDGAR",
            "updatedAt": None,
            "activities": [],
            "investors": [],
            "warnings": [],
        }
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        if value.get("schemaVersion") != SCHEMA_VERSION:
            raise ValueError("schema version mismatch")
        value.setdefault("activities", [])
        value.setdefault("investors", [])
        return value
    except (ValueError, OSError):
        return {
            "schemaVersion": SCHEMA_VERSION,
            "source": "SEC EDGAR",
            "updatedAt": None,
            "activities": [],
            "investors": [],
            "warnings": ["The previous data index could not be read; a fresh index was started."],
        }


def add_activity(index: dict[str, Any], activity: dict[str, Any]) -> bool:
    activities = index.setdefault("activities", [])
    if any(item.get("accession") == activity.get("accession") for item in activities):
        return False
    activities.append(activity)
    activities.sort(key=lambda item: str(item.get("filedAt") or ""), reverse=True)
    del activities[MAX_ACTIVITIES:]
    return True


def add_investor(index: dict[str, Any], filing: dict[str, Any], portfolio: dict[str, Any], output: Path) -> None:
    investors = index.setdefault("investors", [])
    cik = str(filing["cik"])
    path_dir = output / "portfolios"
    path_dir.mkdir(parents=True, exist_ok=True)
    portfolio_filename = cik + "-" + filing["accessionNoDash"] + ".json"
    portfolio_path = path_dir / portfolio_filename
    portfolio_path.write_text(json.dumps(portfolio, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    relative_path = "portfolios/" + portfolio_filename
    investor = next((item for item in investors if str(item.get("cik")) == cik), None)
    if investor is None:
        investor = {"cik": cik, "name": portfolio["investorName"], "portfolios": []}
        investors.append(investor)
    history = investor.setdefault("portfolios", [])
    portfolio_summary = {
        "accession": filing["accession"],
        "form": filing["form"],
        "filedAt": filing.get("filedAt", ""),
        "reportPeriod": portfolio.get("reportPeriod"),
        "portfolioPath": relative_path,
        "portfolioValueUsd": portfolio["portfolioValueUsd"],
        "holdingsCount": portfolio["holdingsCount"],
        "filingUrl": filing["filingUrl"],
    }
    existing_summary = next(
        (item for item in history if item.get("accession") == filing["accession"]),
        None,
    )
    if existing_summary is None:
        history.append(portfolio_summary)
    else:
        # Re-imports can correct filing values or refresh a portfolio parser.
        existing_summary.update(portfolio_summary)
    history.sort(key=lambda item: str(item.get("filedAt") or ""), reverse=True)
    investor["portfolios"] = history[:3]
    latest = investor["portfolios"][0]
    investor["name"] = portfolio["investorName"] if latest["accession"] == filing["accession"] else investor.get("name", portfolio["investorName"])
    investor["latestForm"] = latest.get("form", "13F-HR")
    investor["latestFiledAt"] = latest.get("filedAt", "")
    investor["latestReportPeriod"] = latest.get("reportPeriod")
    investor["portfolioValueUsd"] = latest.get("portfolioValueUsd", 0)
    investor["holdingsCount"] = latest.get("holdingsCount", 0)
    investor["filingUrl"] = latest.get("filingUrl", "")
    investor["portfolios"].sort(key=lambda item: str(item.get("filedAt") or ""), reverse=True)
    investors.sort(key=lambda item: str(item.get("latestFiledAt") or ""), reverse=True)
    del investors[MAX_INVESTORS:]


def normalize_accession(value: str) -> str:
    value = clean_text(value, 40)
    digits = re.sub(r"\D", "", value)
    if len(digits) == 18:
        return digits[:10] + "-" + digits[10:12] + "-" + digits[12:]
    return value


def parse_sec_date(value: str) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    for pattern in ("%d-%b-%Y", "%Y-%m-%d", "%m/%d/%Y"):
        try:
            return dt.datetime.strptime(value.upper(), pattern).date().isoformat()
        except ValueError:
            continue
    return ""


def zip_tsv_rows(archive: zipfile.ZipFile, filename: str):
    member = next(
        (name for name in archive.namelist() if Path(name).name.upper() == filename.upper()),
        None,
    )
    if not member:
        raise ValueError("SEC 13F dataset is missing " + filename)
    with archive.open(member, "r") as raw:
        text_stream = io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")
        yield from csv.DictReader(text_stream, delimiter="\t")


def import_bulk_13f_zip(
    payload: bytes,
    output: Path,
    index: dict[str, Any],
    dataset_url: str,
) -> int:
    """Import the SEC quarterly Form 13F bulk dataset into per-manager JSON files."""
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        submissions: dict[str, dict[str, Any]] = {}
        for row in zip_tsv_rows(archive, "SUBMISSION.tsv"):
            form = clean_text(row.get("SUBMISSIONTYPE", "")).upper()
            if form != "13F-HR":
                # Only original holdings reports are used for the broad baseline.
                # Amendments are collected separately through the current-filing feed.
                continue
            cik_raw = clean_text(row.get("CIK", ""))
            accession = normalize_accession(row.get("ACCESSION_NUMBER", ""))
            report_period = parse_sec_date(row.get("PERIODOFREPORT", ""))
            filed_at = parse_sec_date(row.get("FILING_DATE", ""))
            if not cik_raw or not accession or not report_period or not filed_at:
                continue
            try:
                cik = str(int(cik_raw))
            except ValueError:
                continue
            candidate = {
                "cik": cik,
                "accession": accession,
                "accessionNoDash": re.sub(r"\D", "", accession),
                "form": form,
                "filedAt": filed_at,
                "reportPeriod": report_period,
            }
            previous = submissions.get(cik)
            if previous is None or (report_period, filed_at) > (previous["reportPeriod"], previous["filedAt"]):
                submissions[cik] = candidate

        if not submissions:
            raise ValueError("The SEC 13F dataset contained no original 13F-HR submissions")

        # Keep the latest filing managers first, within the supported public index size.
        selected = sorted(
            submissions.values(),
            key=lambda item: (item["filedAt"], item["reportPeriod"]),
            reverse=True,
        )[:MAX_INVESTORS]
        selected_accessions = {item["accession"] for item in selected}
        filing_names: dict[str, str] = {}
        for row in zip_tsv_rows(archive, "COVERPAGE.tsv"):
            accession = clean_text(row.get("ACCESSION_NUMBER", ""))
            if accession not in selected_accessions:
                continue
            name = clean_text(row.get("FILINGMANAGER_NAME", ""), 200)
            if name:
                filing_names[accession] = name

        holdings_by_accession: dict[str, list[dict[str, Any]]] = {
            accession: [] for accession in selected_accessions
        }
        for row in zip_tsv_rows(archive, "INFOTABLE.tsv"):
            accession = clean_text(row.get("ACCESSION_NUMBER", ""))
            holdings = holdings_by_accession.get(accession)
            if holdings is None or len(holdings) >= MAX_HOLDINGS_PER_PORTFOLIO:
                continue
            issuer = clean_text(row.get("NAMEOFISSUER", ""), 180)
            cusip = clean_text(row.get("CUSIP", ""), 20)
            if not issuer and not cusip:
                continue
            raw_value = parse_number(row.get("VALUE", ""))
            shares = parse_number(row.get("SSHPRNAMT", ""))
            holdings.append({
                "issuer": issuer,
                "titleOfClass": clean_text(row.get("TITLEOFCLASS", ""), 100),
                "cusip": cusip,
                "shares": shares,
                "shareType": clean_text(row.get("SSHPRNAMTTYPE", ""), 10),
                "valueUsd": round(raw_value) if raw_value is not None else None,
                "putCall": clean_text(row.get("PUTCALL", ""), 10),
            })

    imported = 0
    for filing in selected:
        holdings = holdings_by_accession.get(filing["accession"], [])
        if not holdings:
            continue
        name = filing_names.get(filing["accession"], "Institutional manager " + filing["cik"])
        total_value = sum(
            value for value in (item["valueUsd"] for item in holdings) if value is not None
        )
        portfolio = {
            "schemaVersion": SCHEMA_VERSION,
            "valueUnits": "USD",
            "sourceDataset": dataset_url,
            "cik": filing["cik"],
            "investorName": name,
            "accession": filing["accession"],
            "form": filing["form"],
            "filedAt": filing["filedAt"],
            "reportPeriod": filing["reportPeriod"],
            "filingUrl": "",
            "portfolioValueUsd": round(total_value),
            "holdingsCount": len(holdings),
            "holdingsTruncated": len(holdings) >= MAX_HOLDINGS_PER_PORTFOLIO,
            "holdings": holdings,
        }
        filing_base = (
            SEC_ARCHIVES + "/" + filing["cik"] + "/" + filing["accessionNoDash"]
        )
        filing_url = filing_base + "/" + filing["accession"] + "-index.htm"
        portfolio["filingUrl"] = filing_url
        filing_record = {
            **filing,
            "company": name,
            "filingUrl": filing_url,
            "filingBase": filing_base,
        }
        add_investor(index, filing_record, portfolio, output)
        imported += 1

    if not imported:
        raise ValueError("The SEC 13F dataset did not contain usable information tables")
    index["bulk13fDataset"] = dataset_url
    index["bulk13fManagerLimit"] = MAX_INVESTORS
    index["bulk13fValueUnitVersion"] = 2
    index["bulk13fImportedAt"] = utc_now()
    return imported


def bulk_13f_dataset_needs_import(index: dict[str, Any], dataset_url: str) -> bool:
    try:
        imported_limit = int(index.get("bulk13fManagerLimit") or 0)
    except (TypeError, ValueError):
        imported_limit = 0
    try:
        unit_version = int(index.get("bulk13fValueUnitVersion") or 0)
    except (TypeError, ValueError):
        unit_version = 0
    return dataset_url != index.get("bulk13fDataset") or imported_limit < MAX_INVESTORS or unit_version < 2


def import_latest_bulk_13f_dataset(output: Path, index: dict[str, Any]) -> int:
    page_url = "https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets"
    page = sec_get(page_url, accept="text/html,application/xhtml+xml")
    html_page = page.decode("utf-8", "ignore")
    matches = re.findall(r"""href=["']([^"']+_form13f\.zip)["']""", html_page, re.I)
    dataset_url = next(
        (
            urllib.parse.urljoin(page_url, html.unescape(href))
            for href in matches
            if "form-13f-data-sets" in href.lower()
        ),
        "",
    )
    if not dataset_url:
        raise ValueError("The SEC quarterly 13F dataset download link was not found")
    if not bulk_13f_dataset_needs_import(index, dataset_url):
        return 0
    payload = sec_get(dataset_url, accept="application/zip,application/octet-stream,*/*")
    return import_bulk_13f_zip(payload, output, index, dataset_url)



def normalize_company_name(value: str) -> str:
    """Create a conservative company-name key for SEC ticker-list matching."""
    tokens = re.findall(r"[a-z0-9]+", (value or "").lower())
    legal_suffixes = {
        "inc", "incorporated", "corp", "corporation", "company", "co",
        "limited", "ltd", "plc", "llc", "lp", "sa", "nv",
    }
    while tokens and tokens[-1] in legal_suffixes:
        tokens.pop()
    return "".join(tokens)


def load_company_ticker_map() -> dict[str, list[str]]:
    """Load SEC's issuer-name/ticker associations for optional search aliases."""
    url = "https://www.sec.gov/files/company_tickers_exchange.json"
    payload = json.loads(sec_get(url, accept="application/json"))
    fields = payload.get("fields") or ["cik", "name", "ticker", "exchange"]
    ticker_map: dict[str, list[str]] = {}
    for row in payload.get("data", []):
        if isinstance(row, dict):
            record = row
        elif isinstance(row, (list, tuple)):
            record = dict(zip(fields, row))
        else:
            continue
        name = clean_text(str(record.get("name") or ""), 250)
        ticker = clean_text(str(record.get("ticker") or ""), 30).upper()
        key = normalize_company_name(name)
        if not key or not ticker:
            continue
        values = ticker_map.setdefault(key, [])
        if ticker not in values:
            values.append(ticker)
    return ticker_map


def security_bucket(value: str) -> str:
    match = re.search(r"[A-Za-z0-9]", value or "")
    if not match:
        return "other"
    first = match.group(0).upper()
    return first.lower() if first.isalpha() else "0-9"


def compact_number(value: float | int | None) -> float | int | None:
    if value is None:
        return None
    number = float(value)
    if number.is_integer():
        return int(number)
    return round(number, 4)


def build_security_index(
    output: Path,
    index: dict[str, Any],
    ticker_map: dict[str, list[str]] | None = None,
) -> dict[str, int]:
    """Build small query shards so browser search never downloads all portfolios."""
    if ticker_map is None:
        try:
            ticker_map = load_company_ticker_map()
        except Exception as exc:
            print("SEC ticker map unavailable (" + type(exc).__name__ + "); issuer/CUSIP search remains enabled.")
            ticker_map = {}

    securities: dict[str, dict[str, Any]] = {}
    portfolio_count = 0
    for investor in index.get("investors", []):
        cik = str(investor.get("cik") or "").strip()
        history = investor.get("portfolios") or []
        if not cik or not history:
            continue
        relative_path = history[0].get("portfolioPath") or ""
        if not re.fullmatch(r"portfolios/[A-Za-z0-9_-]+\.json", relative_path):
            continue
        portfolio_path = output / relative_path
        try:
            portfolio = json.loads(portfolio_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        portfolio_count += 1
        for holding in portfolio.get("holdings", []):
            issuer = clean_text(str(holding.get("issuer") or ""), 180)
            cusip = clean_text(str(holding.get("cusip") or ""), 20).upper()
            security_class = clean_text(str(holding.get("titleOfClass") or ""), 100)
            put_call = clean_text(str(holding.get("putCall") or ""), 10).upper()
            if not issuer and not cusip:
                continue
            company_key = normalize_company_name(issuer)
            # A CUSIP identifies the reported security. Filing managers sometimes
            # label the same CUSIP with different class text (for example COM vs
            # COMMON STOCK), so do not split those into duplicate search cards.
            key = "|".join((cusip, put_call)) if cusip else "|".join((company_key, normalize_company_name(security_class), put_call))
            if not key.strip("|"):
                continue
            record = securities.get(key)
            if record is None:
                record = {
                    "issuer": issuer or "Issuer not stated",
                    "issuerAliases": [],
                    "cusip": cusip,
                    "securityClass": security_class,
                    "securityClasses": [security_class] if security_class else [],
                    "putCall": put_call,
                    "_positions": {},
                }
                securities[key] = record
            elif issuer and issuer.lower() != str(record["issuer"]).lower() and issuer not in record["issuerAliases"]:
                record["issuerAliases"].append(issuer)
            if security_class and security_class not in record["securityClasses"]:
                record["securityClasses"].append(security_class)
            if not record.get("securityClass") and security_class:
                record["securityClass"] = security_class

            position = record["_positions"].setdefault(cik, [None, None])
            shares = parse_number(str(holding.get("shares") if holding.get("shares") is not None else ""))
            value_usd = parse_number(str(holding.get("valueUsd") if holding.get("valueUsd") is not None else ""))
            if shares is not None:
                position[0] = (position[0] or 0) + shares
            if value_usd is not None:
                position[1] = (position[1] or 0) + value_usd

    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    total_ticker_mapped = 0
    for record in securities.values():
        names = [record["issuer"], *record["issuerAliases"]]
        tickers: list[str] = []
        for name in names:
            for ticker in ticker_map.get(normalize_company_name(name), []):
                if ticker not in tickers:
                    tickers.append(ticker)
        if tickers:
            total_ticker_mapped += 1

        compact_positions = [
            [cik, compact_number(values[0]), compact_number(values[1])]
            for cik, values in record["_positions"].items()
        ]
        compact_positions.sort(
            key=lambda row: (row[2] if row[2] is not None else -1),
            reverse=True,
        )
        public_record = {
            "issuer": record["issuer"],
            "issuerAliases": record["issuerAliases"],
            "cusip": record["cusip"],
            "securityClass": record["securityClass"],
            "securityClasses": record["securityClasses"],
            "putCall": record["putCall"],
            "tickers": tickers,
            "managerCount": len(compact_positions),
            "positions": compact_positions,
        }

        shard_names = {
            security_bucket(record["issuer"]),
            security_bucket(record["cusip"]),
        }
        shard_names.update(security_bucket(ticker) for ticker in tickers)
        for shard in shard_names:
            buckets[shard].append(public_record)

    # Always publish predictable shard names, including empty categories.
    shard_names = [chr(code) for code in range(ord("a"), ord("z") + 1)] + ["0-9", "other"]
    security_dir = output / "securities"
    security_dir.mkdir(parents=True, exist_ok=True)
    for shard in shard_names:
        rows = buckets.get(shard, [])
        rows.sort(key=lambda item: (str(item.get("issuer") or "").lower(), item.get("cusip") or ""))
        document = {
            "schemaVersion": SECURITY_INDEX_VERSION,
            "shard": shard,
            "securities": rows,
        }
        (security_dir / (shard + ".json")).write_text(
            json.dumps(document, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
    for old_file in security_dir.glob("*.json"):
        if old_file.stem not in shard_names:
            old_file.unlink()

    index["securityIndexVersion"] = SECURITY_INDEX_VERSION
    index["securityIndexBuiltAt"] = utc_now()
    index["securityCount"] = len(securities)
    index["securityPortfolioCount"] = portfolio_count
    index["securityTickerMappedCount"] = total_ticker_mapped
    return {
        "securities": len(securities),
        "portfolios": portfolio_count,
        "tickerMapped": total_ticker_mapped,
    }


def collect(output: Path) -> dict[str, Any]:
    output.mkdir(parents=True, exist_ok=True)
    index = load_existing(output)
    old_activity = {item.get("accession") for item in index.get("activities", [])}
    portfolio_accessions = {
        item.get("accession")
        for investor in index.get("investors", [])
        for item in investor.get("portfolios", [])
    }
    warnings: list[str] = []
    bulk_imported = 0
    portfolio_changed = False
    try:
        bulk_imported = import_latest_bulk_13f_dataset(output, index)
        if bulk_imported:
            portfolio_changed = True
            print("Imported " + str(bulk_imported) + " institutional portfolios from the SEC quarterly dataset.")
    except Exception as exc:
        warnings.append("The SEC quarterly Form 13F dataset could not be refreshed (" + type(exc).__name__ + ").")
    feeds: list[tuple[str, str, str, int]] = [
        ("4", "only", "insider", 1),
        ("SC 13D", "include", "ownership", 1),
        ("SC 13G", "include", "ownership", 1),
        ("13F-HR", "include", "institutional", 10),
        ("13F-HR/A", "include", "institutional", 5),
    ]
    new_data = bool(bulk_imported)
    new_filings: list[tuple[dict[str, Any], str]] = []
    for form_type, owner, kind, pages in feeds:
        try:
            for filing in fetch_feed(form_type, owner=owner, pages=pages):
                if filing["accession"] in old_activity:
                    continue
                new_filings.append((filing, kind))
        except Exception as exc:
            warnings.append("The " + form_type + " filing feed could not be refreshed (" + type(exc).__name__ + ").")
    new_filings.sort(key=lambda pair: str(pair[0].get("filedAt") or ""), reverse=True)

    # Process a larger batch so the searchable manager index fills quickly, while keeping requests paced.
    processed_13f = 0
    processed_form4 = 0
    for filing, kind in new_filings:
        activity = make_activity(filing, kind)
        if kind == "insider":
            if processed_form4 >= 50:
                # Leave this accession out of the index so a later scheduled run
                # can parse it instead of permanently recording a metadata-only row.
                continue
            processed_form4 += 1
            try:
                items = archive_items(filing)
                candidates = filing_document_candidates(items, filing["form"])
                for item in candidates[:8]:
                    if not str(item.get("name", "")).lower().endswith(".xml"):
                        continue
                    parsed = parse_form4_xml(sec_get(document_url(filing, item["name"]), accept="application/xml,text/xml,*/*"), filing)
                    if parsed:
                        activity.update(parsed)
                        activity["issuerName"] = parsed.get("issuerName")
                        break
            except Exception:
                activity["parseStatus"] = "unavailable"
        elif kind == "institutional" and filing["form"].startswith("13F-HR"):
            if filing["accession"] not in portfolio_accessions:
                if processed_13f >= 100:
                    # Leave excess 13F filings for a later run.
                    continue
                processed_13f += 1
                try:
                    portfolio = parse_13f_portfolio(filing, filing.get("company") or "Institutional manager")
                    if portfolio:
                        add_investor(index, filing, portfolio, output)
                        portfolio_accessions.add(filing["accession"])
                        portfolio_changed = True
                        activity["portfolioPath"] = "portfolios/" + filing["cik"] + "-" + filing["accessionNoDash"] + ".json"
                        activity["holdingsCount"] = portfolio["holdingsCount"]
                        activity["portfolioValueUsd"] = portfolio["portfolioValueUsd"]
                        activity["reportPeriod"] = portfolio["reportPeriod"]
                    else:
                        activity["parseStatus"] = "information_table_not_found"
                except Exception:
                    activity["parseStatus"] = "unavailable"
        if add_activity(index, activity):
            old_activity.add(filing["accession"])
            new_data = True

    # Rebuild the cross-manager company index only when portfolio holdings change
    # or when a new index version is introduced. Insider/ownership-only updates do
    # not require rescanning the institutional portfolios.
    security_rebuilt = False
    try:
        if portfolio_changed or int(index.get("securityIndexVersion") or 0) < SECURITY_INDEX_VERSION:
            summary = build_security_index(output, index)
            security_rebuilt = True
            print("Built institutional security index: " + json.dumps(summary))
    except Exception as exc:
        warnings.append("The institutional stock search index could not be refreshed (" + type(exc).__name__ + ").")

    # Refresh investor summary cards from the most recently indexed portfolio.
    index["investors"].sort(key=lambda item: str(item.get("latestFiledAt") or ""), reverse=True)
    index["activities"].sort(key=lambda item: str(item.get("filedAt") or ""), reverse=True)
    index["warnings"] = warnings
    if new_data or security_rebuilt or not index.get("updatedAt"):
        index["updatedAt"] = utc_now()
    index["counts"] = {
        "investors": len(index.get("investors", [])),
        "insiderFilings": sum(1 for item in index.get("activities", []) if item.get("kind") == "insider"),
        "ownershipFilings": sum(1 for item in index.get("activities", []) if item.get("kind") == "ownership"),
        "institutionalFilings": sum(1 for item in index.get("activities", []) if item.get("kind") == "institutional"),
    }
    (output / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return index


def main() -> int:
    parser = argparse.ArgumentParser(description="Update PeachInvestor SEC EDGAR public disclosure feed.")
    parser.add_argument("--output", default="public/data/peachinvestor", help="Directory for static JSON output.")
    args = parser.parse_args()
    index = collect(Path(args.output))
    print(json.dumps({
        "updatedAt": index.get("updatedAt"),
        "investors": len(index.get("investors", [])),
        "activities": len(index.get("activities", [])),
        "warnings": index.get("warnings", []),
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
