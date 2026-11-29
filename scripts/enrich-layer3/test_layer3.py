import asyncio
import unittest

from domain_heuristic import (
    AdaptiveConcurrency,
    CompanyRecord,
    SsrfBlockedError,
    build_keyset_query,
    build_queue_claim_query,
    detect_tech_stack,
    extract_extra_socials,
    generate_domain_candidates,
    inspect_company,
    is_public_ip,
    pick_contact_subpages,
    resolve_public_ips,
    safe_fetch_html,
    validate_domain_match,
)


class FakeStreamResponse:
    def __init__(self, status_code: int, body: str = "", headers: dict[str, str] | None = None):
        self.status_code = status_code
        self._body = body.encode("utf-8")
        self.headers = headers or {"content-type": "text/html; charset=utf-8"}

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def aiter_bytes(self):
        yield self._body


class FakeHttpClient:
    def __init__(self, routes: dict[str, FakeStreamResponse]):
        self.routes = routes
        self.calls: list[str] = []

    def stream(self, method: str, url: str, **kwargs):
        self.calls.append(url)
        return self.routes.get(url, FakeStreamResponse(404))


class Layer3Tests(unittest.TestCase):
    def _sample_company(self, **overrides) -> CompanyRecord:
        base = {
            "cnpj": "11222333000181",
            "root": "11222333",
            "trade_name": "SOLARIS ENGENHARIA",
            "legal_name": "SOLARIS ENGENHARIA E PROJETOS LTDA",
            "main_cnae": "7112000",
            "phone": "1134567890",
            "postal_code": "01310100",
            "city_name": "SAO PAULO",
            "state": "SP",
            "size": "03",
        }
        base.update(overrides)
        return CompanyRecord(**base)

    def test_generate_domain_candidates_and_cnae_tlds(self):
        comp = self._sample_company()
        cands = generate_domain_candidates(comp, max_candidates=6)
        self.assertIn("solarisengenharia.com.br", cands)
        self.assertIn("solarisengenharia.com", cands)
        self.assertIn("solarisengenharia.eng.br", cands)
        self.assertLessEqual(len(cands), 6)

        # Reject purely generic / city-only names
        generic = self._sample_company(
            trade_name="PADARIA CENTRAL",
            legal_name="COMERCIO DE ALIMENTOS LTDA",
            main_cnae="4721102",
        )
        self.assertEqual(generate_domain_candidates(generic), [])

    def test_ssrf_ip_guard_and_redirect_blocking(self):
        for private_ip in (
            "127.0.0.1",
            "10.0.0.5",
            "172.16.0.1",
            "192.168.1.10",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "::1",
            "fc00::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
        ):
            self.assertFalse(is_public_ip(private_ip), f"should block {private_ip}")

        for pub_ip in ("93.184.216.34", "1.1.1.1", "2606:2800:220:1:248:1893:25c8:1946"):
            self.assertTrue(is_public_ip(pub_ip), f"should allow {pub_ip}")

        async def fake_resolver(host: str) -> list[str]:
            if host == "public.example.test":
                return ["93.184.216.34"]
            if host == "internal.example.test":
                return ["169.254.169.254"]
            return []

        with self.assertRaises(SsrfBlockedError):
            asyncio.run(resolve_public_ips("localhost", fake_resolver))
        with self.assertRaises(SsrfBlockedError):
            asyncio.run(resolve_public_ips("internal.example.test", fake_resolver))

        # Redirect from public host to private metadata IP must be blocked
        client = FakeHttpClient({
            "https://public.example.test": FakeStreamResponse(
                302, headers={"location": "http://internal.example.test/latest/meta-data"}
            ),
        })
        with self.assertRaises(SsrfBlockedError):
            asyncio.run(safe_fetch_html("https://public.example.test", client=client, resolver=fake_resolver))

    def test_strong_validation_rules(self):
        comp = self._sample_company()

        # Rule 1: exact CNPJ match (0.98)
        res_cnpj = validate_domain_match(comp, "<footer>CNPJ: 11.222.333/0001-81</footer>")
        self.assertIsNotNone(res_cnpj)
        self.assertEqual((res_cnpj.confidence, res_cnpj.rule), (0.98, "cnpj"))

        # Rule 1 rejects directory pages listing > 3 distinct roots (all synthetic valid check-digit CNPJs)
        self.assertIsNone(
            validate_domain_match(
                comp,
                "CNPJ 11.222.333/0001-81 | 12.345.678/0001-95 | 22.333.444/0001-81 | 33.444.555/0001-81",
            )
        )

        # Rule 2: Receita phone match (0.95)
        res_phone = validate_domain_match(comp, "<p>Ligue: (11) 3456-7890</p>")
        self.assertIsNotNone(res_phone)
        self.assertEqual((res_phone.confidence, res_phone.rule), (0.95, "phone"))

        # Rule 3: Street CEP + city + distinctive brand (0.85)
        comp_two_brand = self._sample_company(
            trade_name="AURORA SOLUCOES VERTEX",
            legal_name="AURORA VERTEX SISTEMAS LTDA",
        )
        html_cep = (
            "<title>Aurora Vertex</title>"
            "<p>Rua Exemplo, 100 - CEP 01310-100 - São Paulo - SP</p>"
        )
        res_cep = validate_domain_match(comp_two_brand, html_cep)
        self.assertIsNotNone(res_cep)
        self.assertEqual((res_cep.confidence, res_cep.rule), (0.85, "cep_city_name"))

        # Rule 3 rejects generic municipal *000 CEP
        comp_city_cep = self._sample_company(
            trade_name="AURORA VERTEX",
            legal_name="AURORA VERTEX LTDA",
            postal_code="12300000",
        )
        self.assertIsNone(
            validate_domain_match(
                comp_city_cep,
                "<title>Aurora Vertex</title><p>CEP 12300-000 - São Paulo</p>",
            )
        )

        # Rule 3 rejects missing city even if state letters appear in Portuguese text ("se")
        comp_se = self._sample_company(
            trade_name="AURORA VERTEX",
            legal_name="AURORA VERTEX LTDA",
            city_name="MONTE CLARO",
            state="SE",
        )
        self.assertIsNone(
            validate_domain_match(
                comp_se,
                "<title>Aurora Vertex</title><p>Se precisar, CEP 01310-100 em Outra Cidade</p>",
            )
        )

        # Parked domain must be rejected
        self.assertIsNone(
            validate_domain_match(comp, "<html>This domain is for sale! CNPJ 11.222.333/0001-81</html>")
        )

    def test_single_visit_subpage_extraction_and_tech_stack(self):
        comp = self._sample_company()
        home_html = (
            "<html><head><script src='https://cdn.shopify.com/s/files/app.js'></script>"
            "<script src='https://www.googletagmanager.com/gtm.js?id=GTM-ABC123'></script></head>"
            "<body><h1>Solaris</h1><a href='/contato'>Fale Conosco</a></body></html>"
        )
        contact_html = (
            "<html><body>"
            "<p>CNPJ 11.222.333/0001-81</p>"
            "<a href='https://instagram.com/solaris.eng'>IG</a>"
            "<a href='https://br.linkedin.com/company/solaris-engenharia'>LI</a>"
            "<a href='https://wa.me/5511999998888'>WhatsApp</a>"
            "<a href='https://x.com/solariseng'>X</a>"
            "<script src='https://connect.facebook.net/pt_BR/fbevents.js'></script>"
            "</body></html>"
        )

        async def fake_resolver(host: str) -> list[str]:
            return ["93.184.216.34"] if host == "solarisengenharia.com.br" else []

        client = FakeHttpClient({
            "https://solarisengenharia.com.br": FakeStreamResponse(200, home_html),
            "https://solarisengenharia.com.br/contato": FakeStreamResponse(200, contact_html),
        })

        outcome = asyncio.run(inspect_company(comp, client=client, resolver=fake_resolver))
        self.assertEqual(outcome.status, "accepted")
        self.assertEqual(outcome.website, "https://solarisengenharia.com.br")
        self.assertEqual(outcome.validation.rule, "cnpj")
        self.assertEqual(outcome.socials["instagram"], "https://www.instagram.com/solaris.eng")
        self.assertEqual(outcome.socials["linkedin"], "https://www.linkedin.com/company/solaris-engenharia")
        self.assertEqual(outcome.extra_socials["whatsapp"], "https://wa.me/5511999998888")
        self.assertEqual(outcome.extra_socials["x"], "https://x.com/solariseng")
        self.assertEqual(set(outcome.tech_stack), {"shopify", "gtm", "metaPixel", "whatsapp"})

        # Check subpage discovery helper directly
        subs = pick_contact_subpages("https://solarisengenharia.com.br", home_html)
        self.assertEqual(subs[0], "https://solarisengenharia.com.br/contato")
        self.assertIn("wordpress", detect_tech_stack("<link href='/wp-content/themes/a.css'>"))
        self.assertEqual(
            extract_extra_socials("<a href='https://tiktok.com/@solarisoficial'>tt</a>")["tiktok"],
            "https://www.tiktok.com/@solarisoficial",
        )

    def test_adaptive_concurrency_and_keyset_sql(self):
        ctrl = AdaptiveConcurrency(initial=50, minimum=10, maximum=80, window=10)
        for _ in range(10):
            ctrl.record(errored=True, latency_s=4.5)
        self.assertLess(ctrl.current, 50)
        reduced = ctrl.current
        for _ in range(10):
            ctrl.record(errored=False, latency_s=0.4)
        self.assertGreater(ctrl.current, reduced)

        sql = build_keyset_query(after_cnpj="11222333000181", limit=200, sizes=["03", "05"])
        self.assertIn('e."cnpj" > \'11222333000181\'', sql)
        self.assertIn('COALESCE(c."mei", false) = false', sql)
        self.assertIn('e."emailDomain" IS NULL', sql)
        self.assertIn("c.\"size\" IN ('03', '05')", sql)
        self.assertNotIn("OFFSET", sql.upper())

        qsql = build_queue_claim_query(100)
        self.assertIn("FOR UPDATE SKIP LOCKED", qsql)
        self.assertIn("interval '15 minutes'", qsql)

    def test_web_signals_rank_bands_and_jsonl_merge(self):
        import tempfile
        from web_signals import (
            classify_traffic_band,
            domain_from_url,
            load_jsonl_tech_map,
            lookup_domain_rank,
            parse_rank_csv_lines,
            registrable_domain,
        )

        self.assertEqual(domain_from_url("https://www.Solaris.com.br/sobre"), "solaris.com.br")
        self.assertEqual(registrable_domain("loja.solaris.com.br"), "solaris.com.br")
        self.assertEqual(registrable_domain("app.aurora.com"), "aurora.com")

        self.assertEqual(classify_traffic_band(1), "top10k")
        self.assertEqual(classify_traffic_band(10_000), "top10k")
        self.assertEqual(classify_traffic_band(10_001), "top100k")
        self.assertEqual(classify_traffic_band(100_000), "top100k")
        self.assertEqual(classify_traffic_band(500_000), "top1m")
        self.assertEqual(classify_traffic_band(1_500_000), "unranked")
        self.assertEqual(classify_traffic_band(None), "unranked")

        ranks: dict[str, int] = {}
        parse_rank_csv_lines(["4200,solaris.com.br", "50000,solaris.com.br", "95000,aurora.com"], ranks)
        self.assertEqual(lookup_domain_rank("loja.solaris.com.br", ranks), 4200)
        self.assertEqual(lookup_domain_rank("aurora.com", ranks), 95000)
        self.assertIsNone(lookup_domain_rank("desconhecida.com.br", ranks))

        with tempfile.NamedTemporaryFile("w", suffix=".jsonl", encoding="utf-8") as fh:
            fh.write('{"cnpj":"11222333000181","tech_stack":["shopify","gtm","unknownTool"]}\n')
            fh.flush()
            tech_map = load_jsonl_tech_map(fh.name)
            self.assertEqual(tech_map, {"11222333000181": ["gtm", "shopify"]})


if __name__ == "__main__":
    unittest.main()
