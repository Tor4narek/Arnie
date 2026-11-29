import ast
import pathlib
import re
import unittest

source = pathlib.Path('backend/app.py').read_text(encoding='utf-8')
tree = ast.parse(source)
function = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'recommended_tariff_ids')
namespace = {'re': re}
exec(compile(ast.Module(body=[function], type_ignores=[]), '<selection>', 'exec'), namespace)
select = namespace['recommended_tariff_ids']

class TariffCardsTests(unittest.TestCase):
    tariffs = [{'id': 1, 'name': 'T-400 (90 дней)'}, {'id': 2, 'name': 'T-800'}, {'id': 3, 'name': 'T-100'}]

    def test_plain_text_without_marker(self):
        self.assertEqual(select(self.tariffs, 'Подойдут T-800 и T-400 — 90 дней'), ['2', '1'])

    def test_missing_marker_and_names_still_produces_cards(self):
        self.assertEqual(select(self.tariffs, 'Вот подходящие варианты'), ['1', '2'])

    def test_preferred_first_and_unknown_rejected(self):
        self.assertEqual(select(self.tariffs, 'Основной T-800, альтернатива T-100', '1'), ['2', '3'])
        self.assertEqual(select(self.tariffs, '', 'fake'), ['1', '2'])

    def test_empty_and_single(self):
        self.assertEqual(select([], ''), [])
        self.assertEqual(select(self.tariffs[:1], ''), ['1'])

if __name__ == '__main__':
    unittest.main()

