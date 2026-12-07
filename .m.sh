set -e
npm run measure > /dev/null 2>&1 || true
npm run measure 2>&1 | tail -5
python3 -c "import json;d=json.load(open('numbers.json'));b=[c for c in d['checks'] if not c['ok']];print('checks',len(d['checks']),'fail',b, d['par_median'], d['shapes'])"
