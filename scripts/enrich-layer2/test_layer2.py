import gzip
import io
import unittest
import urllib.error

from common import (
    canonicalize_url,
    extract_cnpjs_from_html,
    extract_socials_from_html,
    is_valid_cnpj,
    normalize_br_phone,
    normalize_cep,
)
from commoncrawl import (
    RateLimiter,
    extract_homepages_from_cdx_block,
    http_get_bytes,
    parse_warc_html,
)
from osm_enrich import filter_cep_fanout, is_street_cep, match_osm_to_receita


class Layer2Tests(unittest.TestCase):
    def test_cnpj_validation_and_extraction(self):
        # 11.222.333/0001-81 is a well-known synthetic valid check-digit CNPJ
        self.assertTrue(is_valid_cnpj("11.222.333/0001-81"))
        self.assertTrue(is_valid_cnpj("11222333000181"))
        self.assertFalse(is_valid_cnpj("11.222.333/0001-80"))
        self.assertFalse(is_valid_cnpj("00.000.000/0000-00"))
        self.assertFalse(is_valid_cnpj("11.111.111/1111-11"))

        html = "<footer>CNPJ: 11.222.333/0001-81 | Fake: 11.222.333/0001-99</footer>"
        self.assertEqual(extract_cnpjs_from_html(html), ["11222333000181"])

    def test_canonicalize_url_and_socials(self):
        self.assertEqual(canonicalize_url("https://www.aurora.example.test/?utm=1", "website"), "https://www.aurora.example.test")
        self.assertIsNone(canonicalize_url("https://cnpj.biz/11222333000181", "website"))
        self.assertIsNone(canonicalize_url("https://www.ifood.com.br/delivery/loja", "website"))
        self.assertEqual(canonicalize_url("@aurora.ofc", "instagram"), "https://www.instagram.com/aurora.ofc")
        self.assertIsNone(canonicalize_url("https://www.linkedin.com/in/joao-silva/", "linkedin"))

        html = (
            '{"sameAs":["https:\\/\\/instagram.com\\/wix\\/","https:\\/\\/instagram.com\\/aurora.ofc\\/"]}'
            '<a href="https://facebook.com/sharer.php?u=x">s</a>'
            '<a href="https://facebook.com/auroraoficial">fb</a>'
            '<a href="https://br.linkedin.com/company/aurora-ltda/">li</a>'
        )
        self.assertEqual(
            extract_socials_from_html(html),
            {
                "instagram": "https://www.instagram.com/aurora.ofc",
                "facebook": "https://www.facebook.com/auroraoficial",
                "linkedin": "https://www.linkedin.com/company/aurora-ltda",
            },
        )

    def test_warc_and_cdx_parsing(self):
        warc = (
            b"WARC/1.0\r\nWARC-Type: response\r\n\r\n"
            b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n"
            b"<html><body>CNPJ 11.222.333/0001-81</body></html>"
        )
        self.assertIn("11.222.333/0001-81", parse_warc_html(gzip.compress(warc)))

        cdx = "\n".join([
            'br,com,aurora)/ 20261110 {"url":"https://aurora.com.br/","status":"200","mime":"text/html","filename":"f.warc.gz","offset":"10","length":"500"}',
            'br,com,aurora)/sobre 20261110 {"url":"https://aurora.com.br/sobre","status":"200","mime":"text/html","filename":"f.warc.gz","offset":"600","length":"500"}',
            'br,com,cnpjbiz)/ 20261110 {"url":"https://cnpj.biz/","status":"200","mime":"text/html","filename":"f.warc.gz","offset":"1200","length":"500"}',
        ])
        seen: set[str] = set()
        recs = extract_homepages_from_cdx_block(gzip.compress(cdx.encode()), "br,com,", seen)
        self.assertEqual(len(recs), 1)
        self.assertEqual(recs[0]["host"], "aurora.com.br")

    def test_rate_limiter_and_403_backoff(self):
        slept: list[float] = []
        now = [100.0]

        def fake_sleep(sec: float) -> None:
            slept.append(sec)
            now[0] += sec

        limiter = RateLimiter(2.0, clock=lambda: now[0], sleeper=fake_sleep)
        calls = [0]

        class FakeResp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_open(req, timeout=25):
            calls[0] += 1
            if calls[0] == 1:
                raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, None)
            return FakeResp(b"ok")

        body = http_get_bytes(
            "https://data.commoncrawl.org/test.gz",
            limiter=limiter,
            urlopen_fn=fake_open,
            sleeper=fake_sleep,
        )
        self.assertEqual(body, b"ok")
        self.assertEqual(calls[0], 2)
        self.assertTrue(any(s >= 15.0 for s in slept))

    def test_osm_matching_and_normalizers(self):
        self.assertEqual(normalize_br_phone("+55 (11) 98765-4321"), "11987654321")
        self.assertEqual(normalize_cep("01310-100"), "01310100")
        self.assertTrue(is_street_cep("01310100"))
        self.assertFalse(is_street_cep("12300000"))
        self.assertFalse(is_street_cep("99900000"))

        self.assertEqual(
            match_osm_to_receita("Padaria Solaris", "phone", "SOLARIS PAES", "SOLARIS ALIMENTOS LTDA"),
            0.95,
        )
        self.assertIsNone(
            match_osm_to_receita("Padaria Estrela", "phone", "SOLARIS PAES", "SOLARIS ALIMENTOS LTDA"),
        )
        self.assertEqual(
            match_osm_to_receita(
                "Solaris Engenharia Paulista",
                "cep",
                "SOLARIS PAULISTA",
                "SOLARIS ENGENHARIA PAULISTA LTDA",
                city_name="SAO PAULO",
            ),
            0.88,
        )
        self.assertIsNone(
            match_osm_to_receita("Padaria Central", "cep", "MERCADO CENTRAL", "CENTRAL COMERCIO LTDA"),
        )
        # Reject city-name and mall false positives on CEP matches
        self.assertIsNone(
            match_osm_to_receita(
                "Faculdade Horizonte - Campus Monte Claro",
                "cep",
                "",
                "PRIMEIRA IGREJA BATISTA DE MONTE CLARO",
                city_name="MONTE CLARO",
            ),
        )
        self.assertIsNone(
            match_osm_to_receita(
                "Monte Claro Shopping",
                "cep",
                "AGENCIA NEGOCIOS MONTE CLARO SHOPPING",
                "BANCO EXEMPLO SA",
                city_name="MONTE CLARO",
            ),
        )

        # Reject CEP fan-out > 3 distinct roots while preserving phone matches and small CEP matches
        candidates = [
            (0, "cep", "11111111000101", 0.88),
            (0, "cep", "22222222000101", 0.88),
            (0, "cep", "33333333000101", 0.88),
            (0, "cep", "44444444000101", 0.88),
            (1, "cep", "55555555000101", 0.88),
            (1, "cep", "55555555000282", 0.88),
            (2, "phone", "66666666000101", 0.95),
            (2, "phone", "77777777000101", 0.95),
            (2, "phone", "88888888000101", 0.95),
            (2, "phone", "99999999000101", 0.95),
        ]
        filtered = filter_cep_fanout(candidates)
        self.assertEqual([c[0] for c in filtered], [1, 1, 2, 2, 2, 2])


if __name__ == "__main__":
    unittest.main()
