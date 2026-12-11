#!/usr/bin/env python3
"""One bounded region-search job from the CRM queue, using Overture official CLI.

GitHub Actions scheduled runner. No CRM customer import and no email sending.
Only stages candidates as unverified; the Supabase RPC validates geographic radius.
"""
import concurrent.futures
import json
import math
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from scripts.download_overture_candidates import convert
from scripts.publish_overture_candidates import BASE, PUBLIC_KEY

SECRET = os.environ.get("OVERTURE_INGEST_SECRET", "")
def rpc(name, arguments):
    if len(SECRET) < 32:
        raise RuntimeError("Missing OVERTURE_INGEST_SECRET")
    payload=json.dumps({"p_secret":SECRET,**arguments}).encode()
    req=Request(BASE+"/rest/v1/rpc/"+name,data=payload,method="POST",
                headers={"apikey":PUBLIC_KEY,"Content-Type":"application/json",
                         "User-Agent":"EurasiagoMapBackground/1.0"})
    for attempt in range(3):
        try:
            with urlopen(req,timeout=45) as response:
                return json.loads(response.read().decode("utf8"))
        except HTTPError as error:
            detail=error.read(800).decode("utf8","replace")
            if error.code not in (429,500,502,503,504):
                raise RuntimeError(f"{name} rejected HTTP {error.code}: {detail}") from error
            if attempt==2:raise
        except (URLError,TimeoutError):
            if attempt==2:raise
        time.sleep(2*(attempt+1))

def tiles(lat,lon,radius):
    # Entire circle covered by rectangular 0.48-degree tiles (CLI max = 0.6 degrees).
    north=min(90,lat+radius/111.2)
    south=max(-90,lat-radius/111.2)
    longitude_span=radius/(111.2*max(.2,math.cos(math.radians(lat))))
    west=max(-180,lon-longitude_span)
    east=min(180,lon+longitude_span)
    lat_count=max(1,math.ceil((north-south)/.48))
    lon_count=max(1,math.ceil((east-west)/.48))
    if lat_count*lon_count>16:
        raise ValueError("区域过大，需要分片处理：当前自动采集最多16个片区，请缩小至50公里内")
    result=[]
    for y in range(lat_count):
        for x in range(lon_count):
            a=west+x*(east-west)/lon_count
            b=south+y*(north-south)/lat_count
            c=west+(x+1)*(east-west)/lon_count
            d=south+(y+1)*(north-south)/lat_count
            result.append(f"{a:.6f},{b:.6f},{c:.6f},{d:.6f}")
    return result

def overture_cli(args, timeout):
    # Emit the useful upstream reason instead of a bare exit code or temp path.
    try:
        return subprocess.run(["overturemaps",*args],check=True,capture_output=True,text=True,timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Overture {args[0]} timed out after {timeout}s") from exc
    except subprocess.CalledProcessError as exc:
        detail=" ".join((exc.stderr or "").splitlines()[-3:]).strip()[:220]
        raise RuntimeError(f"Overture {args[0]} failed (exit {exc.returncode})"+(f": {detail}" if detail else "")) from exc

def download_tile(item):
    bbox,index,output=item
    raw=output/f"region-{index}.geojsonseq"
    overture_cli(["download",f"--bbox={bbox}","-f","geojsonseq",
        "--type=place","-o",str(raw)],timeout=180)
    candidates=output/f"candidates-{index}.ndjson"
    metrics=convert(raw,candidates,2500)
    raw.unlink(missing_ok=True)
    return candidates,metrics

# Common trade terms are multilingual; the UI should not require users to know Overture taxonomy.
KEYWORD_ALIASES = {
    "logistics": ("logistics", "logistik", "spedition", "spediteur", "freight", "cargo", "transport", "supply_chain"),
    "logistic": ("logistics", "logistik", "spedition", "freight", "cargo", "transport"),
    "freight": ("freight", "forwarding", "spedition", "spediteur", "cargo", "transport"),
    "warehouse": ("warehouse", "storage_facility", "lager", "logistikzentrum", "fulfillment"),
    "import": ("import", "import_export", "einfuhr", "importeur"),
    "export": ("export", "import_export", "ausfuhr"),
    "wholesale": ("wholesale", "wholesaler", "grosshandel", "großhandel", "distribut"),
    "distributor": ("distribut", "wholesale", "grosshandel", "großhandel"),
}
def keyword_matches(row,keyword):
    text=(row.get("name","")+" "+row.get("category","")).casefold()
    term=keyword.casefold().strip()
    if not term:return True
    words=KEYWORD_ALIASES.get(term,(term,))
    return any(word in text for word in words)

def current_release():
    # The Overture CLI uses latest STAC. Resolve release for truthful provenance.
    result=overture_cli(["releases","latest"],timeout=40)
    versions=re.findall(r'20\d{2}-\d{2}-\d{2}\.\d+',result.stdout)
    if not versions:
        raise RuntimeError("Unable to determine Overture release used by STAC")
    return versions[-1]

def prepare_region(boxes,release,cache):
    key=(release,*boxes)
    if key in cache:
        return (*cache[key],True)
    candidates=[];scanned=0
    with tempfile.TemporaryDirectory() as tmp:
        base=Path(tmp)
        # Keep upstream concurrency bounded. Don't wait on a slow earlier tile
        # before consuming other completed downloads.
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
            futures=[executor.submit(download_tile,(bbox,i,base)) for i,bbox in enumerate(boxes)]
            # Keep source order deterministic for equal candidate scores.
            parts={}
            for done in concurrent.futures.as_completed(futures):
                path,metric=done.result()
                scanned+=metric["scanned"]
                parts[int(path.stem.split("-")[-1])]=[json.loads(line) for line in path.read_text(encoding="utf8").splitlines() if line.strip()]
            for i in sorted(parts):candidates.extend(parts[i])
    if len(cache)>=2:cache.pop(next(iter(cache)))
    cache[key]=(candidates,scanned)
    return candidates,scanned,False

def process(job,region_cache=None):
    jobid=job["id"]
    try:
        release=current_release()
        rpc('lead_map_worker_set_release',{'p_job_id':jobid,'p_release':release})
        job['release']=release
        r=int(job["radius_km"])
        if r>50:raise ValueError("自动采集目前支持10/25/50公里，100公里可筛选已保存的企业")
        boxes=tiles(float(job["center_lat"]),float(job["center_lng"]),r)
        candidates,scanned,reused=prepare_region(boxes,release,region_cache if region_cache is not None else {})
        dedup={}
        type_keywords={
            "freight":("freight","forward","spedition","logisti","transport","shipping","cargo","container","zoll"),
            "trade":("import","export","trading","handel"),
            "wholesale":("wholesal","distribut","großhandel","grosshandel")
        }
        irrelevant_categories={
            'travel_service','garbage_collection_service','auto_parts_store',
            'party_and_event_planning','clothing_store','art_gallery',
            'adult_education_center','food_and_drink','labor_union',
            'electrician','recycling_center','employment_agency',
            'civic_organization','social_or_community_service',
            'home_improvement_store','automotive_service'
        }
        strong_freight=('freight_forwarding','import_export','motor_freight','freight_and_cargo')
        customer_type=job["customer_type"]
        excluded_mismatch=0
        for row in candidates:
            if (row.get('category') or '').casefold() in irrelevant_categories:
                excluded_mismatch+=1
                continue
            text=(row.get("name","")+" "+row.get("category","")).casefold()
            if customer_type!="all" and not any(w in text for w in type_keywords.get(customer_type,())):
                continue
            # Exact terms stay exact; common logistics terms also match local language labels.
            if not keyword_matches(row,job["keyword"]):continue
            if not isinstance(row.get("lat"),(int,float)) or not isinstance(row.get("lng"),(int,float)):continue
            key=row.get("id")
            if key and (key not in dedup or row.get("quality_score",0)>dedup[key].get("quality_score",0)):
                dedup[key]=row
        # Prefer actual source-published channels over merely matching a business category.
        # This sorts the entire extracted region rather than selecting early geographic records.
        def rank(row):
            category=(row.get('category') or '').casefold()
            relevance=0 if any(word in category for word in strong_freight) else 1
            return (relevance,0 if row.get("emails") else 1,
                    0 if row.get("phones") else 1,-row.get("quality_score",0),row["name"])
        selected=sorted(dedup.values(),key=rank)[:500]
        print(json.dumps({"tiles":len(boxes),"reused_region":reused,"scanned":scanned,"filtered":len(selected),"with_email":sum(bool(x.get("emails")) for x in selected),
                          "with_phone":sum(bool(x.get("phones")) for x in selected),
                          "excluded_unrelated_category":excluded_mismatch,
                          "job_id":jobid}),flush=True)
        for i in range(0,len(selected),50):
            result=rpc("lead_map_worker_ingest",{"p_job_id":jobid,"p_rows":selected[i:i+50]})
            print(json.dumps({"chunk":i//50,**result}),flush=True)
        quality=rpc("lead_map_worker_quality_audit",{"p_job_id":jobid})
        print("QUALITY_AUDIT "+json.dumps(quality,ensure_ascii=False),flush=True)
        outcome=rpc("lead_map_worker_finish",{"p_job_id":jobid})
        print(json.dumps(outcome),flush=True)
    except Exception as error:
        reason=str(error)[:400]
        print(f"Map lead job failed ({jobid}): {reason}",flush=True)
        rpc("lead_map_worker_finish",{"p_job_id":jobid,"p_error":reason})
        raise

def main():
    # Batch a few queued regions per invocation; each one is independently
    # claimed and committed. Bound total runtime under GitHub's 55 min limit.
    deadline=time.monotonic()+45*60
    completed=0
    failed=0
    region_cache={}
    for _ in range(3):
        if time.monotonic()>=deadline:
            break
        job=rpc("lead_map_worker_claim",{})
        if not job or not job.get("id"):
            if not completed and not failed:print("No queued map searches.",flush=True)
            break
        try:
            process(job,region_cache)
            completed+=1
        except Exception as error:
            failed+=1
            print("Job failed, will check remaining queued regions: "+str(error)[:180],flush=True)
    print(json.dumps({"region_jobs_completed":completed,"region_jobs_failed":failed}),flush=True)
    if failed:raise RuntimeError(str(failed)+" map region job(s) failed")

if __name__=="__main__":
    main()
