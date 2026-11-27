import unittest

from geocode import house_number, locate, street_key


class GeocodeTest(unittest.TestCase):
    def test_street_key_drops_type_and_expands_titles(self):
        self.assertEqual(street_key("R DR. João da Silva"), "doutor joao silva")
        self.assertEqual(street_key("AVENIDA Paulista"), "paulista")

    def test_house_number_rejects_non_numeric(self):
        self.assertEqual(house_number(" 120 "), 120)
        self.assertIsNone(house_number("S/N"))

    def setUp(self):
        self.ref = (-23.5, -46.6)
        self.index = {
            "addr": {"paulista": {100: [(-23.5, -46.6)], 120: [(-23.5, -46.598)]}},
            "ways": {"paulista": [(-23.5, -46.599)], "outra": [(-23.5, -46.0)]},
        }

    def test_exact(self):
        self.assertEqual(locate(self.index, "paulista", 100, self.ref, 3)[2], "exact")

    def test_interpolated_between_same_parity_neighbours(self):
        lat, lng, method = locate(self.index, "paulista", 110, self.ref, 3)
        self.assertEqual(method, "interpolated")
        self.assertAlmostEqual(lng, -46.599, places=6)

    def test_metric_without_number_and_nothing_out_of_radius(self):
        self.assertEqual(locate(self.index, "paulista", None, self.ref, 3)[2], "metric")
        self.assertIsNone(locate(self.index, "outra", None, self.ref, 3))


if __name__ == "__main__":
    unittest.main()
