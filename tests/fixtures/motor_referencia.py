"""
Motor de alocacao da Brazil Wealth: implementacao de REFERENCIA.

Serve para o Prisma conferir o proprio motor (_bw-motor.js e bwp-alvo.js) contra
numeros calculados fora dele. Le as bandas de saa.json (mesma pasta).

Pipeline, em ordem fixa:
 0  validacao (liquidez <= patrimonio, scores 0-100, classes da versao)
 1  imunizacao LDI: capital de risco = patrimonio - necessidade de liquidez 12m
 2  governanca: HIBRIDO mantem a banda; DELEGADOR encolhe 50%; PARTICIPATIVO expande 50%
 3  interpolacao LINEAR: bruto = min + (max - min) * score / 100
 4  normalizacao: tatico = bruto / soma(bruto)
 4b ajustes de implementacao (opcional): multiplicadores e classes fixas em R$
 5  consolidacao: valor = capital de risco * tatico; a liquidez volta em RF Pos-fixada
 6  saida: peso final = valor / patrimonio

Uso:
  python3 motor_referencia.py entrada.json
  python3 motor_referencia.py --carta <versao> '<scores json>'   (pesos como a carta publica)
"""
import json, os, sys

AQUI = os.path.dirname(os.path.abspath(__file__))
SAA = json.load(open(os.path.join(AQUI, "saa.json"), encoding="utf-8"))
PERFIS = SAA["perfis"]
LIQUIDEZ = "RF Pós-fixada"


def banda_efetiva(b, disc):
    mn, alvo, mx = b
    if disc == "HIBRIDO":
        return mn, mx
    if disc == "DELEGADOR":
        return alvo - (alvo - mn) * 0.5, alvo + (mx - alvo) * 0.5
    if disc == "PARTICIPATIVO":
        return max(0.0, alvo - (alvo - mn) * 1.5), alvo + (mx - alvo) * 1.5
    raise ValueError(f"discricionariedade invalida: {disc}")


def rodar(e):
    versao = e.get("versao_saa", SAA["vigente"])
    if versao not in SAA["versoes"]:
        raise ValueError(f"versao SAA desconhecida: {versao}")
    V = SAA["versoes"][versao]; classes = V["classes"]
    total = float(e["patrimonio"]); liq = float(e.get("necessidade_liquidez", 0))
    perfil = e["perfil"]; disc = e.get("discricionariedade", "HIBRIDO").upper()
    if perfil not in PERFIS: raise ValueError(f"perfil invalido: {perfil}")
    if total <= 0 or liq < 0: raise ValueError("patrimonio > 0 e liquidez >= 0")
    if liq > total: raise ValueError("ERRO FATAL: necessidade de liquidez maior que o patrimonio")
    sc = dict(e["scores"])
    for c in ("Multimercados", "Previdência"): sc.setdefault(c, 0)
    if set(sc) != set(classes):
        raise ValueError(f"scores com classes erradas para {versao}: {sorted(set(sc) ^ set(classes))}")
    for c, s in sc.items():
        if not 0 <= float(s) <= 100: raise ValueError(f"score fora de 0-100: {c}={s}")

    i = PERFIS.index(perfil); cr = total - liq
    bruto = {}
    for c in classes:
        mn, mx = banda_efetiva(V["bandas"][c][i], disc)
        bruto[c] = mn + (mx - mn) * float(sc[c]) / 100
    soma = sum(bruto.values()); tatico = {c: bruto[c] / soma for c in classes}

    mult = {c: float(v) for c, v in e.get("multiplicadores", {}).items()}
    fixas = {c: float(v) for c, v in e.get("classes_fixas_rs", {}).items()}
    for c in list(mult) + list(fixas):
        if c not in classes: raise ValueError(f"classe desconhecida no ajuste: {c}")
    avisos = []
    if mult or fixas:
        aj = {c: tatico[c] * mult.get(c, 1.0) for c in classes}
        livre = cr - sum(fixas.values())
        if livre < 0: raise ValueError("classes fixas excedem o capital de risco")
        base = sum(aj[c] for c in classes if c not in fixas)
        valor = {c: fixas[c] if c in fixas else (aj[c] / base * livre if base else 0.0) for c in classes}
        for c, v in fixas.items():
            mx = V["bandas"][c][i][2]
            if v / total * 100 > mx: avisos.append(f"{c} fixada acima do teto da banda ({v/total*100:.2f}% contra {mx}%): desvio declarado")
    else:
        valor = {c: cr * tatico[c] for c in classes}
    valor[LIQUIDEZ] += liq

    saida = [{"classe": c, "peso_tatico_pct": tatico[c] * 100, "peso_final_pct": valor[c] / total * 100,
              "valor_rs": valor[c]} for c in classes]
    return {"versao_saa": versao, "perfil": perfil, "discricionariedade": disc,
            "capital_risco": cr, "liquidez_em_rf_pos": liq, "carteira": saida, "avisos": avisos}


def pesos_da_carta(versao, scores):
    """Como a carta publica: Hibrido, liquidez zero, duas casas, o centesimo que sobra vai para RF Pos."""
    out = {}
    for p in PERFIS:
        r = rodar({"versao_saa": versao, "patrimonio": 1_000_000, "perfil": p, "scores": scores})
        w = {x["classe"]: round(x["peso_final_pct"], 2) for x in r["carteira"]}
        w[LIQUIDEZ] = round(w[LIQUIDEZ] + (100 - sum(w.values())), 2)
        out[p] = w
    return out


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--carta":
        print(json.dumps(pesos_da_carta(sys.argv[2], json.loads(sys.argv[3])), ensure_ascii=False, indent=2))
    else:
        print(json.dumps(rodar(json.load(open(sys.argv[1], encoding="utf-8"))), ensure_ascii=False, indent=2))
