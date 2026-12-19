"""Build the optional GeoNames lookup from cities1000.zip and admin1CodesASCII.txt."""
import json, pathlib, sys, zipfile

archive, admin_path = map(pathlib.Path, sys.argv[1:3])
groups = ('AF', 'GL', 'MR', 'SZ')
admin = {}
for line in admin_path.read_text(encoding='utf-8').splitlines():
    code, label, *_ = line.split('\t')
    admin[code] = label
result = {g: {} for g in groups}
focus = set('CN DE PL NL BE FR CZ SK HU AT LT LV EE IT ES GB RO BG RS TR KZ UZ KG TM TJ IR RU BY UA GE AZ'.split())
with zipfile.ZipFile(archive) as z, z.open('cities1000.txt') as f:
    for line in f:
        p = line.decode('utf-8').rstrip('\r\n').split('\t')
        code = p[8]
        if not code or len(code) != 2 or p[6] != 'P':
            continue
        population = int(p[14] or 0)
        if p[7] not in ('PPLC','PPLA') and population < (12000 if code in focus else 75000):
            continue
        shard = next(g for g in groups if g[0] <= code[0] <= g[1])
        result[shard].setdefault(code, []).append([
            p[1], round(float(p[4]), 4), round(float(p[5]), 4),
            population, admin.get(code+'.'+p[10], '')
        ])
for g, data in result.items():
    path=pathlib.Path('src/immutable')/f'lead-map-places-{g.lower()}-20261219.json'
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n',encoding='utf-8')
    print(path, sum(map(len,data.values())), path.stat().st_size)
