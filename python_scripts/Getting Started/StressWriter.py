import pathlib
import time

base = pathlib.Path(__file__).parent
for i in range(8):
  (base / f"stress_out_{i}.txt").write_text(f"line {i}\n" * 5)
  time.sleep(0.35)
print("done")
