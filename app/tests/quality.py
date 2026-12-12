"""10 промптів, типових для застосунку: зберігає відповіді моделі для порівняння «до» і «після».

    python tests/quality.py --model gemma4:12b-it-q4_K_M --out tests/quality_before.json
"""
import argparse
import json
import time
from pathlib import Path

from openai import OpenAI

parser = argparse.ArgumentParser()
parser.add_argument("--base-url", default="http://127.0.0.1:11434/v1")
parser.add_argument("--model", required=True)
parser.add_argument("--out", required=True)
args = parser.parse_args()

client = OpenAI(base_url=args.base_url, api_key="local", timeout=300)
prompts = Path(__file__).with_name("quality_prompts.txt").read_text(encoding="utf-8").splitlines()
rows = []
for i, prompt in enumerate(filter(None, prompts), 1):
    start = time.perf_counter()
    r = client.chat.completions.create(
        model=args.model, messages=[{"role": "user", "content": prompt}],
        temperature=0, seed=1, max_tokens=500, reasoning_effort="none",
    )
    rows.append({"prompt": prompt, "answer": r.choices[0].message.content.strip(),
                 "tokens": r.usage.completion_tokens, "seconds": round(time.perf_counter() - start, 1)})
    print(f"[{i}] {rows[-1]['tokens']} ток., {rows[-1]['seconds']} с\n{rows[-1]['answer']}\n")
Path(args.out).write_text(json.dumps({"model": args.model, "rows": rows}, ensure_ascii=False, indent=2), encoding="utf-8")
