"""Local-only Rotation API integration checks. Python 3.9+, standard library only.
Creates two disposable accounts and test library entries; logs out all sessions.
Run only after checking that the supplied catalogue MBIDs already exist locally.
"""
import concurrent.futures
import http.cookiejar
import json
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = 'http://127.0.0.1:8080'
API = '/api/v1/library'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect(),
            urllib.request.HTTPCookieProcessor(self.jar))

    def call(self, method, path, expected, body=None, csrf=True):
        headers = {'Accept': 'application/json'}
        if method not in ('GET', 'HEAD') and csrf:
            token = next((c.value for c in self.jar if c.name == 'XSRF-TOKEN'), None)
            if token is None:
                raise RuntimeError('Missing CSRF cookie')
            headers['X-XSRF-TOKEN'] = urllib.parse.unquote(token)
        payload = None if body is None else json.dumps(body).encode('utf-8')
        if payload is not None:
            headers['Content-Type'] = 'application/json'
        request = urllib.request.Request(BASE + path, data=payload, headers=headers, method=method)
        try:
            response = self.opener.open(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            status = response.code
            raw = response.read()
        if status != expected:
            raise RuntimeError(f'{method} {path}: HTTP {status}, expected {expected}')
        return json.loads(raw) if raw else None


def require(condition, label):
    if not condition:
        raise RuntimeError(label)


def concurrent_pair(left, right):
    barrier = threading.Barrier(2, timeout=10)
    def run(operation):
        barrier.wait()
        return operation()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        a, b = pool.submit(run, left), pool.submit(run, right)
        return a.result(), b.result()


def register(client):
    email = f'rotation-library-{uuid.uuid4().hex}@example.com'
    password = f'Rotation-{uuid.uuid4().hex}!'
    client.call('GET', '/sanctum/csrf-cookie', 204)
    profile = client.call('POST', '/api/v1/auth/register', 201, {
        'name': 'Rotation Library Smoke', 'email': email,
        'password': password, 'password_confirmation': password})['data']
    require(profile['email'] == email, 'Unexpected account identity')
    return email, password, profile['id']


def main():
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python rotation-library-concurrency.py ALBUM_MBID RELEASE_MBID')
    album, release = (str(uuid.UUID(arg)) for arg in sys.argv[1:])
    a, b, outsider = Client(), Client(), Client()
    signed_in = []
    def page(client, kind):
        result = client.call('GET', f'{API}/{kind}?limit=100&offset=0', 200)
        require(result['meta']['total'] == len(result['data']), f'Unexpected page size: {kind}')
        return result['data']
    try:
        email, password, owner_id = register(a)
        signed_in.append(a)
        b.call('GET', '/sanctum/csrf-cookie', 204)
        login = b.call('POST', '/api/v1/auth/login', 200, {'email': email, 'password': password})
        signed_in.append(b)
        require(login['data']['id'] == owner_id, 'Second session has wrong identity')
        _, _, outsider_id = register(outsider)
        signed_in.append(outsider)
        require(outsider_id != owner_id, 'Accounts must differ')
        for client in (a, b):
            require(client.call('GET', '/api/v1/auth/me', 200)['data']['id'] == owner_id, 'Invalid owner session')
        print('PASS  Two owner sessions and separate outsider account')
        path = f'{API}/wishlist/{album}'
        a.call('PUT', path, 419, csrf=False)
        require(not page(a, 'wishlist'), 'CSRF failure changed wishlist')
        print('PASS  CSRF rejects private write without token')
        concurrent_pair(lambda: a.call('PUT', path, 200), lambda: b.call('PUT', path, 200))
        rows = page(a, 'wishlist')
        require(len(rows) == 1 and rows[0]['album']['mbid'] == album, 'Concurrent wishlist invariant failed')
        print('PASS  Concurrent wishlist PUTs -> one row')
        path = f'{API}/ratings/{album}'
        concurrent_pair(lambda: a.call('PUT', path, 200, {'score': 7}),
                        lambda: b.call('PUT', path, 200, {'score': 9}))
        rows = page(a, 'ratings')
        require(len(rows) == 1 and rows[0]['album']['mbid'] == album and rows[0]['score'] in (7, 9), 'Rating invariant failed')
        print('PASS  Concurrent rating PUTs -> one valid rating')
        path = f'{API}/listening/{album}'
        first, second = concurrent_pair(lambda: a.call('POST', path, 201), lambda: b.call('POST', path, 201))
        event_ids = {first['data']['id'], second['data']['id']}
        require(len(event_ids) == 2 and {r['id'] for r in page(a, 'listening')} == event_ids, 'Listening invariant failed')
        print('PASS  Concurrent listening POSTs -> two events')
        path = f'{API}/collection/releases/{release}'
        first, second = concurrent_pair(lambda: a.call('POST', path, 201), lambda: b.call('POST', path, 201))
        item_ids = {first['data']['id'], second['data']['id']}
        rows = page(a, 'collection')
        require(len(item_ids) == 2 and {r['id'] for r in rows} == item_ids and all(r['release']['mbid'] == release for r in rows), 'Collection invariant failed')
        print('PASS  Concurrent collection POSTs -> two copies')
        item = first['data']['id']
        path = f'{API}/collection/{item}'
        concurrent_pair(lambda: a.call('PATCH', path, 200, {'notes': 'Concurrency smoke test'}),
                        lambda: b.call('PATCH', path, 200, {'acquired_on': '2020-01-01'}))
        result = a.call('GET', path, 200)['data']
        require(result['notes'] == 'Concurrency smoke test' and result['acquired_on'] == '2020-01-01', 'Concurrent partial update lost a field')
        print('PASS  Concurrent partial PATCHes preserve both fields')
        for kind in ('wishlist', 'ratings', 'listening', 'collection'):
            require(not page(outsider, kind), f'Private list leaked: {kind}')
        require(outsider.call('GET', f'{API}/wishlist/{album}', 200)['data']['saved'] is False, 'Wishlist leaked')
        require(outsider.call('GET', f'{API}/ratings/{album}', 200)['data']['score'] is None, 'Rating leaked')
        outsider.call('GET', path, 404)
        outsider.call('PATCH', path, 404, {'notes': 'unauthorized'})
        outsider.call('DELETE', path, 404)
        outsider.call('DELETE', f'{API}/listening/{next(iter(event_ids))}', 404)
        outsider.call('DELETE', f'{API}/wishlist/{album}', 204)
        outsider.call('DELETE', f'{API}/ratings/{album}', 204)
        require(len(page(a, 'wishlist')) == 1 and len(page(a, 'ratings')) == 1 and len(page(a, 'listening')) == 2 and len(page(a, 'collection')) == 2, 'Outsider changed owner data')
        require(a.call('GET', path, 200)['data']['notes'] == 'Concurrency smoke test', 'Outsider changed notes')
        print('PASS  Cross-account reads and writes isolated')
        print('PASS  8/8 scenarios. Disposable accounts and test rows remain in local database.')
    finally:
        for client in signed_in:
            try:
                client.call('POST', '/api/v1/auth/logout', 204)
            except Exception:
                print('WARNING: Could not log out one test session.', file=sys.stderr)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(f'FAIL: {exc}', file=sys.stderr)
        sys.exit(1)
