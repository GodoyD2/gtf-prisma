#!/usr/bin/env python3
"""
Baixa o histórico de proventos dos papéis das carteiras.

O plano da brapi em uso não dá acesso a dividendos, então a fonte é o
Fundamentus: gratuito, sem cadastro e sem limite prático. Escreve
dados/proventos.json, consumido pelo scripts/importar-gtf.mjs.

    python3 scripts/proventos.py              # tickers das carteiras e da base
    python3 scripts/proventos.py PETR4 VALE3  # só esses

Sem provento a rentabilidade reconstruída fica abaixo da real: o preço cai na
data com e nada entra no lugar. Numa carteira de dividendos isso são pontos
percentuais por ano, não ruído.
"""

import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAIDA = os.path.join(RAIZ, 'dados', 'proventos.json')

CABECALHO = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
                  'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
    'Accept-Language': 'pt-BR,pt;q=0.9',
}

LINHA = re.compile(r'<tr[^>]*>(.*?)</tr>', re.S)
CELULA = re.compile(r'<td[^>]*>(.*?)</td>', re.S)
DATA = re.compile(r'^(\d{2})/(\d{2})/(\d{4})$')


def numero(texto):
    limpo = texto.replace('.', '').replace(',', '.').strip()
    try:
        return float(limpo)
    except ValueError:
        return None


def iso(texto):
    m = DATA.match(texto.strip())
    return f'{m.group(3)}-{m.group(2)}-{m.group(1)}' if m else None


def classificar(tipo):
    t = tipo.upper()
    if 'JRS' in t or 'JCP' in t or 'JUROS' in t:
        return 'jcp'
    if 'RENDIMENTO' in t:
        return 'rendimento'
    if 'AMORTIZ' in t or 'RESTITUI' in t:
        return 'restituicao'
    return 'dividendo'


def buscar(papel):
    url = f'https://www.fundamentus.com.br/proventos.php?papel={papel}&tipo=2'
    req = urllib.request.Request(url, headers=CABECALHO)
    bruto = urllib.request.urlopen(req, timeout=30).read()
    texto = bruto.decode('iso-8859-1', 'ignore')

    saida = []
    for linha in LINHA.findall(texto):
        celulas = [html.unescape(re.sub(r'<.*?>', '', c)).strip() for c in CELULA.findall(linha)]
        if len(celulas) < 4:
            continue
        dataCom = iso(celulas[0])
        valor = numero(celulas[1])
        if not dataCom or valor is None or valor <= 0:
            continue

        # "Por quantas ações": muito provento é cotado por lote de 100 ou 1000.
        # Ignorar isso infla o valor em duas ou três ordens de grandeza.
        por = numero(celulas[4]) if len(celulas) > 4 else 1
        if not por or por <= 0:
            por = 1

        saida.append({
            'dataCom': dataCom,
            'pagamento': iso(celulas[3]) if len(celulas) > 3 else None,
            'valor': round(valor / por, 8),
            'tipo': classificar(celulas[2] if len(celulas) > 2 else ''),
            'rotulo': celulas[2] if len(celulas) > 2 else '',
        })

    saida.sort(key=lambda x: x['dataCom'])
    return saida


def tickers_das_carteiras():
    achados = set()
    try:
        comp = json.load(open(os.path.join(RAIZ, 'dados', 'gtf-composicoes.json'), encoding='utf-8'))
        for meses in comp.get('carteiras', {}).values():
            for registro in meses.values():
                achados.update(registro.get('pesos', {}))
    except Exception:
        pass
    try:
        base = json.load(open(os.path.join(RAIZ, 'data', 'db.json'), encoding='utf-8'))
        for tx in base.get('transacoes', []):
            if tx.get('ticker'):
                achados.add(tx['ticker'])
    except Exception:
        pass
    return sorted(achados)


def main():
    pedidos = [t.upper() for t in sys.argv[1:]] or tickers_das_carteiras()
    if not pedidos:
        print('\n  Nenhum ticker para buscar.\n')
        return

    base = {}
    if os.path.exists(SAIDA):
        base = json.load(open(SAIDA, encoding='utf-8'))
    papeis = base.setdefault('papeis', {})

    print('')
    print(f'  Proventos · Fundamentus · {len(pedidos)} papéis')
    print('')

    falhas = []
    for i, papel in enumerate(pedidos, 1):
        try:
            lista = buscar(papel)
            papeis[papel] = lista
            marca = f'{len(lista):3} proventos'
            if lista:
                marca += f'  {lista[0]["dataCom"]} a {lista[-1]["dataCom"]}'
            print(f'  {i:3}/{len(pedidos)}  {papel:8} {marca}')
        except urllib.error.HTTPError as erro:
            falhas.append(f'{papel}: HTTP {erro.code}')
            print(f'  {i:3}/{len(pedidos)}  {papel:8} HTTP {erro.code}')
        except Exception as erro:
            falhas.append(f'{papel}: {erro}')
            print(f'  {i:3}/{len(pedidos)}  {papel:8} {erro}')
        time.sleep(0.35)   # não martelar o Fundamentus

    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    json.dump(base, open(SAIDA, 'w', encoding='utf-8'), ensure_ascii=False, sort_keys=True)

    total = sum(len(v) for v in papeis.values())
    print('')
    print(f'  {len(papeis)} papéis, {total} proventos em {os.path.relpath(SAIDA, RAIZ)}')
    if falhas:
        print(f'  {len(falhas)} falharam: ' + ', '.join(falhas[:6]))
    print('')


if __name__ == '__main__':
    main()
