import unittest
import json
from contextlib import asynccontextmanager
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import ActionFilter, app, router_search_context, tariff_recommendation, workflow_routes, selected_equipment_from_speech, selected_displayed_tariff, wants_skip_provider_router, equipment_comparison


class WorkflowRoutingTests(unittest.TestCase):
    def test_first_means_first_displayed_tariff(self):
        options=[{'shown':True,'id':'400'}, {'shown':True,'id':'100'}, {'shown':False,'id':'800'}]
        self.assertEqual(selected_displayed_tariff('хочу первый',options),0)
        self.assertEqual(selected_displayed_tariff('давай второй тариф',options),1)
        self.assertIsNone(selected_displayed_tariff('сколько стоит первый?',options))
        self.assertIsNone(selected_displayed_tariff('не хочу первый',options))
    def test_spoken_equipment_choice_requires_an_unambiguous_model(self):
        options=[{'model':'Cudy M3000 (1-Pack)'},{'model':'Cudy WR3000'}]
        self.assertEqual(selected_equipment_from_speech('давай куди виар три тысячи',options),1)
        self.assertEqual(selected_equipment_from_speech('куди дабл ю а три тысячи',options),1)
        self.assertEqual(selected_equipment_from_speech('давай первый',options),0)
        self.assertEqual(selected_equipment_from_speech('второй роутер',options),1)
        self.assertIsNone(selected_equipment_from_speech('а чем они отличаются',options))
        self.assertIsNone(selected_equipment_from_speech('я же сказал три тысячи',options))
        self.assertIsNone(selected_equipment_from_speech('сколько стоит куди виар три тысячи?',options))

    def test_equipment_comparison_uses_catalog_facts_and_skip_requires_clear_intent(self):
        comparison=equipment_comparison([
            {'model':'Cudy M3000 (1-Pack)','price':4500,'wan_gbps':2.5},
            {'model':'Cudy WR3000','price':3500},
        ])
        self.assertIn('4500 ₽, WAN до 2.5 Гбит/с',comparison)
        self.assertIn('3500 ₽, скорость WAN в каталоге не указана',comparison)
        self.assertTrue(wants_skip_provider_router('у меня свой роутер'))
        self.assertTrue(wants_skip_provider_router('не нужен мне роутер'))
        self.assertFalse(wants_skip_provider_router('иди на хуй'))
        self.assertFalse(wants_skip_provider_router('а чем отличаются роутеры'))

    def test_saved_equipment_closes_catalog_route(self):
        options={'equipment':[{'model':'Cudy WR3000','price':3500}]}
        routes=workflow_routes({'order_status':'created','stage':'installation_saved',
                                'selected_tariff_id':'1','saved_equipment':'Cudy WR3000'},options)
        self.assertNotIn('equipment',routes)
        self.assertIn('summary',routes)

    def test_blocked_order_status_is_reported_without_involving_model(self):
        with TestClient(app) as client, patch('backend.app.key', side_effect=AssertionError('No model call expected')):
            with patch.dict('os.environ', {'ALLOWED_ORIGINS': 'https://skynet.ru'}):
                with client.websocket_connect('/ws', headers={'Origin': 'https://skynet.ru'}) as ws:
                    ws.receive_json()
                    for status, expected in (('existing', 'уже есть заявка'), ('unknown', 'статус заявки')):
                        ws.send_json({'type': 'text.message', 'request_id': status, 'text': 'Ну так запроси тарифы',
                                      'workflow': {'form_open': True, 'order_status': status, 'tariff_status': 'not_requested'}})
                        reply = ws.receive_json()
                        self.assertEqual(reply['type'], 'assistant.text.final')
                        self.assertIn(expected, reply['text'].lower())
                        self.assertNotIn('запрос отправлен', reply['text'].lower())
                        self.assertEqual(ws.receive_json()['state'], 'idle')

    def test_confirmation_intent_uses_a_workflow_event_instead_of_model_prose(self):
        workflow = {'order_status': 'not_created', 'form_open': True, 'address_selected': True,
                    'awaiting_details_confirmation': True, 'sms_pending': False, 'stage': 'details'}

        class ModelResponse:
            def __init__(self, output):
                self.output = output

            def raise_for_status(self):
                pass

            async def aiter_lines(self):
                yield 'data: ' + json.dumps({'choices': [{'delta': {'content': self.output}}]})
                yield 'data: [DONE]'

        class MockModel:
            def __init__(self, output):
                self.output = output

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            @asynccontextmanager
            async def stream(self, *args, **kwargs):
                yield ModelResponse(self.output)

        cases = [
            ('да все верно давай погнали мне тарифчик', '[[WORKFLOW_ACTION:confirm_details]]', 'confirm_details', {}, {}),
            ('всё верно, но пока не отправляйте', 'Данные подтверждены, жду тарифы.', None, {}, {}),
            ('куда придёт код?', '[[WORKFLOW_ACTION:sms_status]]', 'sms_status', {}, {}),
            ('тут что-то не сходится', '[[WORKFLOW_ACTION:correct_details]]', 'correct_details', {}, {}),
            ('адрес верный, телефон другой',
             '[[WORKFLOW_ACTION:confirm_details]][[FORM_DATA:{"phone":"9990001234"}]]', None, {}, {}),
            ('Нужен дом с литерой А', '[[WORKFLOW_ACTION:select_address:2]]', 'select_address',
             {}, {'address': ['Примерная, 20', 'Примерная, 20А']}),
            ('Мне подойдёт тот, что ниже на экране', '[[WORKFLOW_ACTION:select_tariff:2]]', 'select_tariff',
             {'order_status': 'created', 'stage': 'tariff'}, {'tariff': [{'id': '1'}, {'id': '2'}]}),
            ('У меня модель из второй карточки', '[[WORKFLOW_ACTION:select_router:2]]', 'select_router',
             {'order_status': 'created', 'stage': 'router_candidate', 'selected_tariff_id': '1'},
             {'router': [{'model': 'A64'}, {'model': 'VR400'}]}),
            ('Модель я уже назвал, проверьте характеристики', '[[WORKFLOW_ACTION:check_own_router:TP-Link Archer VR400]]', None,
             {'order_status': 'created', 'stage': 'router', 'selected_tariff_id': '1'}, {}),
            ('Мне пока нужно только узнать цену', '[[WORKFLOW_ACTION:confirm_equipment]]', None,
             {'order_status': 'created', 'stage': 'equipment', 'selected_tariff_id': '1'},
             {'equipment': [{'model': 'WR3000', 'price': 3500}]}),
            ('Подходит вечер тридцатого', '[[WORKFLOW_ACTION:select_slot:2]]', None,
             {'order_status': 'created', 'stage': 'installation', 'selected_tariff_id': '1'},
             {'slot': [{'date': '2026-11-30', 'time': '17:00'}]}),
            ('Я ещё не решил', '[[WORKFLOW_ACTION:confirm_equipment]][[WORKFLOW_ACTION:decline_equipment]]', None,
             {'order_status': 'created', 'stage': 'equipment_confirmation', 'selected_tariff_id': '1'},
             {'pending_equipment': {'model': 'WR3000', 'price': 3500}}),
        ]
        for utterance, output, expected_route, state, options in cases:
            with self.subTest(utterance=utterance), TestClient(app) as client:
                with patch.dict('os.environ', {'YANDEX_API_KEY': 'mock', 'YANDEX_FOLDER_ID': 'mock',
                                               'ALLOWED_ORIGINS': 'https://skynet.ru'}):
                    with (patch('backend.app.httpx.AsyncClient', return_value=MockModel(output)),
                          patch('backend.app.search_router', return_value=[]) as search):
                        with client.websocket_connect('/ws', headers={'Origin': 'https://skynet.ru'}) as socket:
                            socket.receive_json()
                            socket.send_json({'type': 'text.message', 'request_id': 'test', 'text': utterance,
                                              'workflow': {**workflow, **state}, 'options': options})
                            events = []
                            while True:
                                event = socket.receive_json()
                                events.append(event)
                                if event['type'] == 'state.changed' and event['state'] in ('idle', 'error'):
                                    break
                self.assertEqual(next((e['route'] for e in events if 'route' in e), None), expected_route)
                if 'check_own_router' in output:
                    search.assert_awaited_once_with('tp-link.com', 'Archer VR400', 'mock', 'mock')
                    self.assertTrue(any(e['type'] == 'router.searching' for e in events))
                else:
                    self.assertFalse(any(e['type'] == 'assistant.text.delta' for e in events))
                self.assertFalse(any('жду тарифы' in e.get('text', '') for e in events))
                self.assertEqual(events[-1]['state'], 'idle')

    def test_router_recommendation_text_opens_cards_without_fake_confirmation(self):
        class Response:
            def raise_for_status(self): pass
            async def aiter_lines(self):
                yield 'data: ' + json.dumps({'choices': [{'delta': {'content': 'Советую Cudy M3000. Добавить его к заявке?'}}]})
                yield 'data: [DONE]'
        class Model:
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            @asynccontextmanager
            async def stream(self, *args, **kwargs): yield Response()
        with TestClient(app) as client, patch.dict('os.environ', {'YANDEX_API_KEY':'mock','YANDEX_FOLDER_ID':'mock','ALLOWED_ORIGINS':'https://skynet.ru'}):
            with patch('backend.app.httpx.AsyncClient', return_value=Model()):
                with client.websocket_connect('/ws', headers={'Origin':'https://skynet.ru'}) as ws:
                    ws.receive_json()
                    ws.send_json({'type':'text.message','request_id':'router','text':'хочу подобрать',
                                  'workflow':{'order_status':'created','stage':'router','selected_tariff_id':'1'}})
                    events=[]
                    while True:
                        event=ws.receive_json()
                        events.append(event)
                        if event['type']=='state.changed' and event['state']=='idle': break
        reply=next(e['text'] for e in events if e['type']=='assistant.text.final')
        self.assertNotIn('Добавить его',reply)
        self.assertTrue(any(e.get('action')=='offer_equipment' and e.get('items') for e in events))

    def test_router_lookup_and_calendar_request_run_even_without_model_prose(self):
        status = {'order_status': 'created', 'stage': 'router', 'selected_tariff_id': '1'}
        cases = [
            ('у меня роутер тп линк аркер виар четыреста', [], 'router.searching'),
            ('проверяй', [{'role': 'user', 'content': 'мой роутер TP-Link Archer VR400'}], 'router.searching'),
            ('не нужен мне роутер, дай время для посещения монтажника', [], 'ui.action'),
            ('предложи даты', [], 'ui.action'),
        ]
        for utterance, history, expected in cases:
            with self.subTest(utterance=utterance), TestClient(app) as client:
                with patch.dict('os.environ', {'YANDEX_API_KEY': 'mock', 'YANDEX_FOLDER_ID': 'mock',
                                               'ALLOWED_ORIGINS': 'https://skynet.ru'}):
                    with (patch('backend.app.search_router', return_value=[]) as search,
                          patch('backend.app.httpx.AsyncClient', side_effect=AssertionError('No model call expected'))):
                        with client.websocket_connect('/ws', headers={'Origin': 'https://skynet.ru'}) as ws:
                            ws.receive_json()
                            ws.send_json({'type': 'text.message', 'request_id': 'flow', 'text': utterance,
                                          'workflow': status, 'history': history})
                            events = []
                            while True:
                                event = ws.receive_json()
                                events.append(event)
                                if event['type'] == 'state.changed' and event['state'] in ('idle', 'error'):
                                    break
                        chosen = next(e for e in events if e['type'] == expected)
                        if expected == 'router.searching':
                            self.assertEqual(chosen['model'], 'Archer VR400')
                            search.assert_awaited_once_with('tp-link.com', 'Archer VR400', 'mock', 'mock')
                        else:
                            self.assertEqual(chosen['route'], 'installation')
                            search.assert_not_awaited()
                        self.assertEqual(events[-1]['state'], 'idle')

    def test_router_confirmation_does_not_capture_installation_or_equipment(self):
        history = [{'role': 'assistant', 'content': 'Проверить роутер TP-Link Archer A64?'}]
        for stage, utterance in (
            ('equipment_confirmation', 'да'),
            ('installation', 'давай тридцатого ноября в семнадцать'),
            ('sms', 'проверь код'),
        ):
            with self.subTest(stage=stage):
                self.assertEqual(router_search_context({'stage': stage}, utterance, history), (None, None))
        self.assertEqual(router_search_context({'stage': 'router'}, 'да', history)[0],
                         ('tp-link.com', 'Archer A64'))

    def test_model_actions_cannot_write_or_route_during_sms(self):
        action_filter = ActionFilter()
        self.assertEqual(action_filter.feed('[[WORKFLOW_AC'), '')
        self.assertEqual(action_filter.feed('TION:installation]]'), '')
        self.assertEqual(action_filter.workflow_action, 'installation')
        action_filter.feed('[[WORKFLOW_ACTION:unrecognised]]')
        self.assertEqual(action_filter.workflow_action, 'installation')
        self.assertEqual(workflow_routes({'order_status': 'created', 'sms_pending': True}), set())
        self.assertEqual(workflow_routes({'order_status': 'created', 'selected_tariff_id': '8',
                                          'stage': 'equipment_confirmation'}), {'installation', 'summary', 'delivery'})

    def test_tariff_text_reports_the_same_prices_and_terms_as_card_records(self):
        tariffs = [
            {'id': 8, 'name': 'T-800 (90 дней)', 'price_month': 3300, 'price_add': '1500'},
            {'id': 4, 'name': 'Хочу СкайНэт 400', 'price_month': 2300},
        ]
        reply = tariff_recommendation(tariffs, ['8', '4'])
        self.assertIn('3300 ₽ за 90 дн, доплата 1500 ₽', reply)
        self.assertIn('2300 ₽, период оплаты уточняется', reply)


if __name__ == '__main__':
    unittest.main()

