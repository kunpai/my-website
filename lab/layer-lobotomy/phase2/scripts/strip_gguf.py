"""Copy a GGUF without its tokenizer.* metadata (the page ships tokenizer.json).

Usage: python strip_gguf.py in.gguf out.gguf   (run with llama.cpp's gguf-py installed)
Tensor bytes are copied unchanged.
"""
import sys

from gguf import GGUFReader, GGUFWriter, GGUFValueType


def main(src: str, dst: str) -> None:
    r = GGUFReader(src)
    arch = bytes(r.fields["general.architecture"].parts[-1]).decode()
    w = GGUFWriter(dst, arch)
    for name, f in r.fields.items():
        if name.startswith(("tokenizer.", "GGUF.")) or name == "general.architecture":
            continue
        vt = f.types[0]
        if vt == GGUFValueType.ARRAY:
            continue  # only tokenizer arrays use this in our files
        val = f.parts[f.data[0]]
        val = bytes(val).decode() if vt == GGUFValueType.STRING else val.tolist()[0]
        w.add_key_value(name, val, vt)
    for t in r.tensors:
        w.add_tensor(t.name, t.data, raw_dtype=t.tensor_type)  # shape derived from the byte layout
    w.write_header_to_file()
    w.write_kv_data_to_file()
    w.write_tensors_to_file()
    w.close()


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
