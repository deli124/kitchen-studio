# The plan-picture reader's files

Read by `apps/editor/lib/plan-ocr.ts` in the browser when the "From a floor plan" dialog opens. The
app serves them itself; nothing is fetched from anywhere else at run time. Downloaded on
2026-11-27 from the sources below and checked against these SHA-256 sums.

| File | Bytes | SHA-256 | Source | Licence |
|---|---|---|---|---|
| `ppocrv5-mobile-det.onnx` | 4 826 518 | `a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d` | https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx (`inference.onnx`) | Apache-2.0 (`LICENSE-PaddleOCR.txt`) |
| `ppocrv5-mobile-cyrillic-rec.onnx` | 8 048 799 | `5371ee1ddaa7983cc62d0818d99e982b6804638c85e4f960d59a574094e172e5` | https://huggingface.co/PaddlePaddle/cyrillic_PP-OCRv5_mobile_rec_onnx (`inference.onnx`) | Apache-2.0 |
| `ppocrv5-cyrillic-dict.txt` | 2 781 | `db40aa52ceb112055be80c694afdf655d5d2c4f7873704524cc16a447ca913ba` | the `character_dict` of that repository's `inference.yml` (6 991 bytes, `5c76cc91fa98410178a09f498db10050d0ec1634a660053d3005ab7be581f501`), one character a line, 850 lines | Apache-2.0 |
| `ort.wasm.min.mjs` | 53 725 | `c21d9c326d453a4a61398270c804d5979e118540597cb0c07f7b3d64e6098234` | npm `onnxruntime-web@1.31.1` (`dist/`; tarball integrity `sha512-5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==`) | MIT (`LICENSE-onnxruntime.txt`) |
| `ort-wasm-simd-threaded.mjs` | 24 738 | `30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3` | same package | MIT |
| `ort-wasm-simd-threaded.wasm` | 14 848 852 | `4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d` | same package | MIT |

`LICENSE-PaddleOCR.txt` is the Apache-2.0 text from https://github.com/PaddlePaddle/PaddleOCR (`LICENSE`).
`LICENSE-onnxruntime.txt` is the MIT text with the copyright line every file of the package carries
(the package declares `"license": "MIT"` and ships no licence file of its own).
