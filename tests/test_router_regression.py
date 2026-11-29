import unittest
from backend.router_search import resolve_router_request, verified_router_facts, router_facts_message

class RouterRegression(unittest.TestCase):
    def test_explicit_port_facts_and_speed_alias(self):
        facts=verified_router_facts([{'snippet':'WAN: 10/100/1000 Mbps; LAN: 1 Gbps','title':'router','url':'https://www.tp-link.com/'}])
        self.assertEqual(facts['wan_mbps'],1000)
        self.assertIsNone(facts['lan_count'])
        self.assertIn('800',router_facts_message('Archer',facts,{'speed_mbps':800}))
        self.assertIsNone(verified_router_facts([{'snippet':'Wi-Fi AC1200 1.2 Gbps'}]))
    def test_spoken_model_starts_exact_lookup(self):
        text='у меня роутер это тп линк арчер а шестьдесят четыре а ц тысяча триста'
        self.assertEqual(resolve_router_request(text, [], True), ('tp-link.com', 'Archer A64'))

    def test_confirmation_continues_named_model(self):
        history=[{'role':'assistant','content':'Могу проверить роутер TP-Link Archer A64 AC1300. Проверить сейчас?'}]
        self.assertEqual(resolve_router_request('окей давай', history, True), ('tp-link.com', 'Archer A64'))
        self.assertIsNone(resolve_router_request('нет не проверяй', history, True))

    def test_typed_model(self):
        self.assertEqual(resolve_router_request('мой роутер TP-Link Archer A64 AC1300', [], True), ('tp-link.com', 'Archer A64'))

    def test_missing_model_never_guessed(self):
        self.assertIsNone(resolve_router_request('у меня роутер тп линк', [], True))

if __name__=='__main__':unittest.main()

