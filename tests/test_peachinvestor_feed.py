import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from scripts.peachinvestor.update_feed import (
    extract_report_period,
    bulk_13f_dataset_needs_import,
    import_bulk_13f_zip,
    normalize_accession,
    parse_13f_xml,
    parse_atom_feed,
    parse_form4_xml,
    build_security_index,
)


class PeachInvestorSECParsingTests(unittest.TestCase):
    def test_atom_feed_extracts_accession_from_unpadded_archive_cik(self):
        payload = b"""<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <title>4 - ACME CORP. (0001234567) (Issuer)</title>
            <link href="https://www.sec.gov/Archives/edgar/data/1234567/000123456725000001/0001234567-25-000001-index.htm" />
            <summary>Filed: 2025-02-03</summary>
            <updated>2025-02-03T14:02:00-05:00</updated>
          </entry>
        </feed>"""
        entries = parse_atom_feed(payload)
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["cik"], "1234567")
        self.assertEqual(entries[0]["accession"], "0001234567-25-000001")
        self.assertEqual(entries[0]["form"], "4")
        self.assertEqual(entries[0]["filedAt"], "2025-02-03")
        self.assertTrue(entries[0]["filingUrl"].startswith("https://www.sec.gov/"))

    def test_form4_reads_nested_value_elements_and_computes_transaction_value(self):
        payload = b"""<?xml version="1.0"?>
        <ownershipDocument>
          <issuer><issuerName>Acme Corporation</issuerName><issuerTradingSymbol>ACME</issuerTradingSymbol></issuer>
          <reportingOwner><reportingOwnerId><rptOwnerName>Jane Doe</rptOwnerName><rptOwnerCik>0000001234</rptOwnerCik></reportingOwnerId></reportingOwner>
          <nonDerivativeTable><nonDerivativeTransaction>
            <securityTitle><value>Common Stock</value></securityTitle>
            <transactionDate><value>2025-02-01</value></transactionDate>
            <transactionCoding><transactionCode><value>P</value></transactionCode></transactionCoding>
            <transactionAmounts>
              <transactionShares><value>10</value></transactionShares>
              <transactionPricePerShare><value>12.50</value></transactionPricePerShare>
            </transactionAmounts>
            <postTransactionAmounts><sharesOwnedFollowingTransaction><value>110</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
            <ownershipNature><directOrIndirectOwnership><value>D</value></directOrIndirectOwnership></ownershipNature>
          </nonDerivativeTransaction></nonDerivativeTable>
        </ownershipDocument>"""
        filing = {"company": "Acme Corporation", "cik": "1234", "accession": "0000001234-25-000001", "form": "4"}
        parsed = parse_form4_xml(payload, filing)
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["issuerName"], "Acme Corporation")
        self.assertEqual(parsed["symbol"], "ACME")
        self.assertEqual(parsed["ownerName"], "Jane Doe")
        transaction = parsed["transactions"][0]
        self.assertEqual(transaction["code"], "P")
        self.assertEqual(transaction["action"], "Open-market purchase")
        self.assertEqual(transaction["date"], "2025-02-01")
        self.assertEqual(transaction["shares"], 10)
        self.assertEqual(transaction["price"], 12.5)
        self.assertEqual(transaction["valueUsd"], 125)
        self.assertEqual(transaction["sharesAfter"], 110)
        self.assertEqual(transaction["ownership"], "D")

    def test_13f_information_table_converts_reported_thousands_to_dollars(self):
        payload = b"""<?xml version="1.0"?>
        <edgarSubmission>
          <coverPage><reportCalendarOrQuarter>2025-12-31</reportCalendarOrQuarter></coverPage>
          <informationTable><infoTable>
            <nameOfIssuer>APPLE INC</nameOfIssuer>
            <titleOfClass>COM</titleOfClass>
            <cusip>037833100</cusip>
            <value>125000</value>
            <shrsOrPrnAmt><sshPrnamt>1000000</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt>
          </infoTable></informationTable>
        </edgarSubmission>"""
        holdings, report_period = parse_13f_xml(payload)
        self.assertEqual(report_period, "2025-12-31")
        self.assertEqual(len(holdings), 1)
        self.assertEqual(holdings[0]["issuer"], "APPLE INC")
        self.assertEqual(holdings[0]["cusip"], "037833100")
        self.assertEqual(holdings[0]["shares"], 1_000_000)
        self.assertEqual(holdings[0]["valueUsd"], 125_000)

    def test_bulk_13f_dataset_indexes_all_selected_managers_and_their_latest_original_report(self):
        files = {
            "SUBMISSION.tsv": (
                "ACCESSION_NUMBER\tFILING_DATE\tSUBMISSIONTYPE\tCIK\tPERIODOFREPORT\n"
                "000000123426000001\t14-NOV-2026\t13F-HR\t0000001234\t30-SEP-2026\n"
                "0000001234-26-000002\t20-NOV-2026\t13F-HR/A\t0000001234\t30-SEP-2026\n"
                "0000001234-26-000003\t14-AUG-2026\t13F-HR\t0000001234\t30-JUN-2026\n"
                "0000005678-26-000001\t14-NOV-2026\t13F-HR\t0000005678\t30-SEP-2026\n"
            ),
            "COVERPAGE.tsv": (
                "ACCESSION_NUMBER\tFILINGMANAGER_NAME\n"
                "0000001234-26-000001\tExample Capital LLC\n"
                "0000001234-26-000002\tExample Capital LLC\n"
                "0000001234-26-000003\tExample Capital LLC\n"
                "0000005678-26-000001\tAlpha Investment Partners\n"
            ),
            "INFOTABLE.tsv": (
                "ACCESSION_NUMBER\tINFOTABLE_SK\tNAMEOFISSUER\tTITLEOFCLASS\tCUSIP\tVALUE\tSSHPRNAMT\tSSHPRNAMTTYPE\tPUTCALL\n"
                "0000001234-26-000001\t1\tACME INC\tCOM\t111111111\t1250\t100\tSH\t\n"
                "0000001234-26-000002\t1\tAMENDMENT ONLY\tCOM\t222222222\t9999\t200\tSH\t\n"
                "0000001234-26-000003\t1\tOLDER REPORT\tCOM\t333333333\t500\t50\tSH\t\n"
                "0000005678-26-000001\t1\tBETA CORP\tCOM\t444444444\t2500\t400\tSH\t\n"
            ),
        }
        payload = io.BytesIO()
        with zipfile.ZipFile(payload, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, content in files.items():
                archive.writestr(name, content)

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir)
            index = {"investors": [], "activities": []}
            imported = import_bulk_13f_zip(
                payload.getvalue(),
                output,
                index,
                "https://www.sec.gov/example_form13f.zip",
            )
            self.assertEqual(imported, 2)
            self.assertEqual(len(index["investors"]), 2)
            example = next(item for item in index["investors"] if item["cik"] == "1234")
            self.assertEqual(example["name"], "Example Capital LLC")
            self.assertEqual(example["latestReportPeriod"], "2026-09-30")
            portfolio_path = output / example["portfolios"][0]["portfolioPath"]
            self.assertTrue(portfolio_path.exists())
            portfolio = json.loads(portfolio_path.read_text(encoding="utf-8"))
            self.assertEqual(portfolio["holdingsCount"], 1)
            self.assertEqual(portfolio["portfolioValueUsd"], 1_250)
            self.assertEqual(portfolio["holdings"][0]["issuer"], "ACME INC")
            self.assertTrue(portfolio["filingUrl"].endswith("0000001234-26-000001-index.htm"))
            self.assertEqual(index["bulk13fDataset"], "https://www.sec.gov/example_form13f.zip")
            self.assertEqual(index["bulk13fManagerLimit"], 2500)
            self.assertEqual(index["bulk13fValueUnitVersion"], 2)
            self.assertEqual(portfolio["valueUnits"], "USD")

    def test_quarterly_dataset_reimports_when_manager_index_limit_increases(self):
        url = "https://www.sec.gov/example_form13f.zip"
        self.assertTrue(bulk_13f_dataset_needs_import({"bulk13fDataset": url, "bulk13fManagerLimit": 1000}, url))
        self.assertTrue(bulk_13f_dataset_needs_import({"bulk13fDataset": url, "bulk13fManagerLimit": 2500}, url))
        self.assertFalse(bulk_13f_dataset_needs_import({"bulk13fDataset": url, "bulk13fManagerLimit": 2500, "bulk13fValueUnitVersion": 2}, url))
        self.assertTrue(bulk_13f_dataset_needs_import({"bulk13fDataset": "old.zip", "bulk13fManagerLimit": 2500}, url))


    def test_existing_portfolio_summary_is_refreshed_when_reimported(self):
        from scripts.peachinvestor.update_feed import add_investor

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir)
            index = {
                "investors": [{
                    "cik": "1234",
                    "name": "Example Capital",
                    "portfolios": [{
                        "accession": "0000001234-26-000001",
                        "form": "13F-HR",
                        "filedAt": "2026-11-16",
                        "reportPeriod": "2026-09-30",
                        "portfolioPath": "portfolios/old.json",
                        "portfolioValueUsd": 1250000,
                        "holdingsCount": 1,
                        "filingUrl": "https://www.sec.gov/old",
                    }],
                }],
            }
            portfolio = {
                "investorName": "Example Capital",
                "accession": "0000001234-26-000001",
                "form": "13F-HR",
                "filedAt": "2026-11-16",
                "reportPeriod": "2026-09-30",
                "portfolioValueUsd": 1250,
                "holdingsCount": 1,
                "holdings": [],
            }
            filing = {
                "cik": "1234",
                "accession": "0000001234-26-000001",
                "accessionNoDash": "000000123426000001",
                "form": "13F-HR",
                "filedAt": "2026-11-16",
                "filingUrl": "https://www.sec.gov/new",
            }
            add_investor(index, filing, portfolio, output)
            investor = index["investors"][0]
            self.assertEqual(len(investor["portfolios"]), 1)
            self.assertEqual(investor["portfolioValueUsd"], 1250)
            self.assertEqual(investor["portfolios"][0]["portfolioValueUsd"], 1250)
            refreshed = json.loads((output / "portfolios/1234-000000123426000001.json").read_text(encoding="utf-8"))
            self.assertEqual(refreshed["portfolioValueUsd"], 1250)


    def test_build_security_index_groups_positions_and_maps_ticker_and_cusip_shards(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir)
            (output / "portfolios").mkdir()
            portfolio_one = {
                "holdings": [
                    {"issuer": "APPLE INC", "titleOfClass": "COM", "cusip": "037833100", "shares": 100, "valueUsd": 20000},
                    {"issuer": "MICROSOFT CORP", "titleOfClass": "COM", "cusip": "594918104", "shares": 20, "valueUsd": 8000},
                    {"issuer": "ALPHABET INC", "titleOfClass": "COM", "cusip": "02079K305", "shares": 30, "valueUsd": 9000},
                ]
            }
            portfolio_two = {
                "holdings": [
                    {"issuer": "Apple Inc.", "titleOfClass": "Common Stock", "cusip": "037833100", "shares": 50, "valueUsd": 10000},
                ]
            }
            (output / "portfolios/1234-one.json").write_text(json.dumps(portfolio_one), encoding="utf-8")
            (output / "portfolios/5678-two.json").write_text(json.dumps(portfolio_two), encoding="utf-8")
            index = {
                "investors": [
                    {"cik": "1234", "portfolios": [{"portfolioPath": "portfolios/1234-one.json"}]},
                    {"cik": "5678", "portfolios": [{"portfolioPath": "portfolios/5678-two.json"}]},
                ]
            }

            summary = build_security_index(
                output,
                index,
                ticker_map={"apple": ["AAPL"], "microsoft": ["MSFT"], "alphabet": ["GOOGL"]},
            )

            self.assertEqual(summary["securities"], 3)
            self.assertEqual(summary["portfolios"], 2)
            self.assertEqual(index["securityIndexVersion"], 2)
            apple_shard = json.loads((output / "securities/a.json").read_text(encoding="utf-8"))
            apple = next(item for item in apple_shard["securities"] if item["issuer"] == "APPLE INC")
            self.assertEqual(apple["tickers"], ["AAPL"])
            self.assertEqual(apple["managerCount"], 2)
            self.assertEqual(apple["securityClasses"], ["COM", "Common Stock"])
            self.assertEqual(apple["positions"], [["1234", 100, 20000], ["5678", 50, 10000]])

            cusip_shard = json.loads((output / "securities/0-9.json").read_text(encoding="utf-8"))
            self.assertTrue(any(item["cusip"] == "037833100" for item in cusip_shard["securities"]))
            ticker_shard = json.loads((output / "securities/g.json").read_text(encoding="utf-8"))
            self.assertTrue(any("GOOGL" in item["tickers"] for item in ticker_shard["securities"]))

    def test_bulk_accessions_are_normalised_for_archive_paths(self):
        self.assertEqual(normalize_accession("000000123426000001"), "0000001234-26-000001")
        self.assertEqual(normalize_accession("0000001234-26-000001"), "0000001234-26-000001")

    def test_report_period_can_be_extracted_from_cover_document(self):
        document = "<edgarSubmission><reportCalendarOrQuarter>2025-09-30</reportCalendarOrQuarter></edgarSubmission>"
        self.assertEqual(extract_report_period(document), "2025-09-30")


    def test_collector_processes_a_large_but_bounded_batch_each_run(self):
        import inspect
        from scripts.peachinvestor import update_feed

        source = inspect.getsource(update_feed.collect)
        self.assertIn('("13F-HR", "include", "institutional", 10)', source)
        self.assertIn('("13F-HR/A", "include", "institutional", 5)', source)
        self.assertIn("processed_13f >= 100", source)
        self.assertIn("processed_form4 >= 50", source)
        from scripts.peachinvestor import update_feed
        self.assertEqual(update_feed.MAX_INVESTORS, 2500)


if __name__ == "__main__":
    unittest.main()
