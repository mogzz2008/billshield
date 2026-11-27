import json, asyncio, edge_tts, subprocess
scenes=json.load(open('scenes.json'))
async def main():
    for s in scenes:
        await edge_tts.Communicate(s['text'], 'en-US-AndrewNeural', rate='+4%').save(f"out/{s['id']}.mp3")
asyncio.run(main())
d={}
for s in scenes:
    out=subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f"out/{s['id']}.mp3"],capture_output=True,text=True).stdout.strip()
    d[s['id']]=float(out)
json.dump(d,open('out/durations.json','w'),indent=1); print(d, sum(d.values()))
