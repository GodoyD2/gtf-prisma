#!/usr/bin/env python3
"""
Extrai a composição mensal das carteiras recomendadas da GTF.

Lê os PDFs mensais ("Dividendos GTF Capital - 01.07.2026.pdf") e, opcionalmente,
a composição corrente das planilhas GTF_Dashboard_*.xlsx. Escreve tudo em
dados/gtf-composicoes.json, que é a entrada do scripts/importar-gtf.mjs.

    python3 scripts/gtf_composicoes.py ~/Downloads
    python3 scripts/gtf_composicoes.py ~/Downloads /outra/pasta

Rode de novo quando chegar PDF novo: o arquivo é reescrito somando o que já
existia, então não perde competência antiga.
"""

import glob
import json
import os
import re
import sys
import unicodedata

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAIDA = os.path.join(RAIZ, 'dados', 'gtf-composicoes.json')

# Ticker da B3: 4 alfanuméricos + 1 ou 2 dígitos. Cobre PETR4, KLBN11, TSMC34,
# A1MD34. O PDF às vezes injeta espaço de kerning no meio ("LIL Y34"), por isso
# a montagem é por tentativa e não por regex direto na linha.
TICKER = re.compile(r'^[A-Z0-9]{4}\d{1,2}$')

# Erro de digitação nos PDFs de origem. Sem isso o papel some da carteira
# naquele mês e o peso dele evapora, o que estraga o rebalanceamento.
CORRECOES = {
    'CSGM3': 'CSMG3',   # Copasa
    'MNDE3': 'MDNE3',   # Moura Dubeux
    # Troca de ticker, não é papel novo: a posição continua. Sem isso o
    # importador venderia o antigo por preço parado e compraria o novo.
    'ODPV3': 'SAUD3',   # Odontoprev virou BradSaúde em 05/05/2026
}


def normalizar(texto):
    return unicodedata.normalize('NFKD', texto).encode('ascii', 'ignore').decode().lower()


def ler_ticker(linha):
    """Devolve o ticker no começo da linha, tolerando espaços de kerning."""
    prefixo = re.match(r'^[A-Z0-9 ]+', linha)
    if not prefixo:
        return None
    candidato = prefixo.group(0).replace(' ', '')
    for tamanho in (7, 6, 5):
        if len(candidato) >= tamanho and TICKER.match(candidato[:tamanho]):
            achado = candidato[:tamanho]
            return CORRECOES.get(achado, achado)
    return None


def ler_peso(linha):
    """Último percentual da linha. '7 ,5%' e '12,5%' viram 0.075 e 0.125.
    O sinal importa: a Agressiva antiga era long/short e tinha peso negativo."""
    achado = re.findall(r'(-?\s?[\d][\d ]*(?:,\s?\d+)?)\s*%', linha)
    if not achado:
        return None
    bruto = achado[-1].replace(' ', '').replace(',', '.')
    try:
        return round(float(bruto) / 100, 6)
    except ValueError:
        return None


def slug_do_arquivo(nome):
    """As carteiras trocaram de marca no meio do caminho: os PDFs antigos são
    'The Link Investimentos' e os novos 'GTF Capital'. O que identifica é o
    nome da carteira, não a marca."""
    n = normalizar(nome)
    if 'agressiva' in n:
        return 'agressiva'
    if 'dividendo' in n:
        return 'dividendos'
    if 'bdr' in n:
        return 'bdrs'
    return None


def competencia_do_arquivo(nome):
    """Data do rebalanceamento no nome. Aceita 01.07.2026 e 05.01.26."""
    m = re.search(r'(\d{2})[.\-_](\d{2})[.\-_](\d{2,4})', nome)
    if not m:
        return None
    dia, mes, ano = m.group(1), m.group(2), m.group(3)
    if len(ano) == 2:
        ano = f'20{ano}'
    if not (1 <= int(mes) <= 12 and 1 <= int(dia) <= 31):
        return None
    return f'{ano}-{mes}-{dia}'


def competencia_do_conteudo(leitor):
    """Alguns PDFs não têm data no nome ("... Agosto.pdf"). O texto costuma
    trazer 'Rebalanceamento ... no fechamento do dia DD/MM/AAAA'."""
    for pagina in leitor.pages[:4]:
        texto = (pagina.extract_text() or '').replace('\n', ' ')
        m = re.search(r'fechamento\s+d[oa]\s+dia\s+(\d{2})/(\d{2})/(\d{4})', texto, re.I)
        if m:
            return f'{m.group(3)}-{m.group(2)}-{m.group(1)}'
    return None


def ler_pdf(caminho):
    import pypdf
    leitor = pypdf.PdfReader(caminho)
    pesos = {}

    # A composição costuma estar na pág. 2, mas varia. Varre as primeiras
    # páginas e fica com a que produzir a maior soma de pesos.
    melhor = {}
    for pagina in leitor.pages[:4]:
        texto = pagina.extract_text() or ''
        linhas = [l.strip() for l in texto.split('\n')]
        atual = {}
        for i, linha in enumerate(linhas):
            if not linha:
                continue
            ticker = ler_ticker(linha)
            if not ticker:
                continue
            peso = ler_peso(linha)
            # Nome comprido quebra em uma ou duas linhas e empurra o percentual
            # pra frente ("CSMG3 Companhia de Saneamento" / "de Minas Gerais" /
            # "10%"). Procura adiante, parando se aparecer outro ticker.
            passo = 1
            while peso is None and i + passo < len(linhas) and passo <= 3:
                proxima = linhas[i + passo]
                if ler_ticker(proxima):
                    break
                if re.fullmatch(r'-?\s?[\d][\d ,]*%', proxima):
                    peso = ler_peso(proxima)
                passo += 1
            if peso is not None and 0 < abs(peso) <= 0.6:
                atual[ticker] = peso
        if abs(sum(atual.values()) - 1) < abs(sum(melhor.values()) - 1):
            melhor = atual
    pesos = melhor

    # Alterações do mês (entra/sai), quando dá pra ler. É só informativo.
    entra, sai = [], []
    for pagina in leitor.pages[1:4]:
        texto = pagina.extract_text() or ''
        if 'Entra' not in texto or 'Sai' not in texto:
            continue
        for linha in texto.split('\n'):
            achados = re.findall(r'\b([A-Z0-9]{4}\d{1,2})\b', linha.replace(' ', ''))
            if len(achados) == 2:
                entra.append(achados[0])
                sai.append(achados[1])
        break

    return pesos, entra, sai, competencia_do_conteudo(leitor)


def ler_xlsx(caminho):
    """Composição corrente da planilha de acompanhamento."""
    import openpyxl
    wb = openpyxl.load_workbook(caminho, data_only=True)

    revisao = None
    ws = wb['Configurações']
    for linha in ws.iter_rows(values_only=True):
        celulas = [('' if v is None else str(v)) for v in linha]
        if len(celulas) > 2 and 'ltima revis' in celulas[1]:
            m = re.search(r'(\d{2})/(\d{2})/(\d{4})', celulas[2])
            if m:
                revisao = f'{m.group(3)}-{m.group(2)}-{m.group(1)}'

    pesos = {}
    ws = wb['Composição']
    for linha in ws.iter_rows(min_row=4, values_only=True):
        v = list(linha) + [None] * 12
        ticker, peso = v[1], v[2]
        if not isinstance(ticker, str) or not TICKER.match(ticker.strip()):
            continue
        if not isinstance(peso, (int, float)) or peso <= 0:
            continue
        pesos[ticker.strip()] = round(float(peso), 6)

    return pesos, revisao


def main():
    pastas = sys.argv[1:] or [os.path.expanduser('~/Downloads')]

    base = {}
    if os.path.exists(SAIDA):
        base = json.load(open(SAIDA, encoding='utf-8'))

    carteiras = base.setdefault('carteiras', {})

    for pasta in pastas:
        pasta = os.path.expanduser(pasta)

        # Varre a pasta e as subpastas (os PDFs antigos vivem em BDRs/2025/).
        pdfs = sorted(glob.glob(os.path.join(pasta, '**', '*.pdf'), recursive=True))
        for caminho in pdfs:
            nome = os.path.basename(caminho)
            slug = slug_do_arquivo(nome)
            if not slug:
                continue
            try:
                pesos, entra, sai, competenciaInterna = ler_pdf(caminho)
            except Exception as erro:
                print(f'  ! {nome}: {erro}')
                continue

            # Data do nome manda; se não houver, usa a que está no texto.
            competencia = competencia_do_arquivo(nome) or competenciaInterna
            if not competencia:
                print(f'  ! {nome}: sem data no nome nem no conteúdo')
                continue
            if not pesos:
                print(f'  ! {nome}: nenhuma composição reconhecida')
                continue

            registro = carteiras.setdefault(slug, {}).setdefault(competencia, {})
            # PDF ganha da planilha: é o documento oficial do rebalanceamento.
            registro.update({'pesos': pesos, 'origem': nome, 'entra': entra, 'sai': sai})
            soma = sum(pesos.values())
            marca = 'ok ' if abs(soma - 1) < 0.005 else 'ATENCAO'
            print(f'  {marca} {slug:11} {competencia}  {len(pesos):2} ativos  soma {soma*100:6.2f}%  {nome[:40]}')

        for caminho in sorted(glob.glob(os.path.join(pasta, 'GTF_Dashboard_*.xlsx'))):
            nome = os.path.basename(caminho)
            slug = slug_do_arquivo(nome)
            if not slug:
                continue
            try:
                pesos, revisao = ler_xlsx(caminho)
            except Exception as erro:
                print(f'  ! {nome}: {erro}')
                continue
            if not pesos or not revisao:
                continue
            registro = carteiras.setdefault(slug, {}).setdefault(revisao, {})
            if 'pesos' not in registro:  # não sobrescreve o que veio de PDF
                registro.update({'pesos': pesos, 'origem': nome, 'entra': [], 'sai': []})
                soma = sum(pesos.values())
                marca = 'ok ' if abs(soma - 1) < 0.005 else 'ATENCAO'
                print(f'  {marca} {slug:11} {revisao}  {len(pesos):2} ativos  soma {soma*100:6.2f}%  {nome[:40]}')

    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    json.dump(base, open(SAIDA, 'w', encoding='utf-8'), indent=1, ensure_ascii=False, sort_keys=True)

    print()
    tickers = set()
    for slug, meses in sorted(carteiras.items()):
        datas = sorted(meses)
        print(f'  {slug:11} {len(datas):2} competências: {datas[0]} a {datas[-1]}')
        for d in datas:
            tickers.update(meses[d]['pesos'])
    print()
    print(f'  {len(tickers)} tickers no total')
    print(f'  gravado em {os.path.relpath(SAIDA, RAIZ)}')


if __name__ == '__main__':
    main()
