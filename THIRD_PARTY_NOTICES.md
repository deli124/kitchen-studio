# Third-party notices

Kitchen Studio is built on these projects. Keep this file and every LICENSE file when you ship it.

| Project | License | How it is used |
|---|---|---|
| [Pascal Editor](https://github.com/pascalorg/editor) `daa1de8` (c) 2026 Pascal Group Inc. | MIT (`LICENSE`) | The editor this repository is a fork of. The Pascal name and logo are not used in the product. |
| [WoodworkingShop](https://github.com/RajwanYair/WoodworkingShop) `c358938` (c) 2026 Ryair | MIT (below) | `packages/quote/src/nesting.ts` adapts its cut optimizer. |
| [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer), three-mesh-bvh (c) Garrett Johnson | MIT | Photoreal picture. |
| glslSmartDeNoise (c) 2018-2019 Michele Morrone | BSD 2-Clause | Denoiser inside three-gpu-pathtracer. |
| three.js, React Three Fiber, Next.js, React, Zustand, Zod, Lingui, Tailwind CSS, Lucide | MIT / ISC | Runtime libraries. |
| Noto Sans (c) Google | OFL 1.1 | Interface font, downloaded at build time. |
| [Qwen-Image-Edit](https://huggingface.co/Qwen/Qwen-Image-Edit-2511) | Apache-2.0 | Optional, only on the GPU server. |
| [TRELLIS.2](https://github.com/microsoft/TRELLIS.2) (c) Microsoft | MIT | Optional, only on the GPU server. Check the licenses of its own dependencies (for example nvdiffrast) before selling that feature. |

| [oidn-web](https://github.com/pissang/oidn-web) (c) 2024 pissang | MIT | AI noise removal in the browser. |
| [Open Image Denoise weights](https://github.com/RenderKit/oidn-weights), Intel | Apache-2.0 (`apps/editor/public/oidn/LICENSE.txt`) | The model oidn-web runs. |
| [model-viewer](https://github.com/google/model-viewer), Google | Apache-2.0 | Phone view and AR. |
| [node-qrcode](https://github.com/soldair/node-qrcode) | MIT | Codes for AR links and part labels. |
| [write-excel-file](https://gitlab.com/catamphetamine/write-excel-file) | MIT | Excel files. |
| [dnd kit](https://github.com/clauderic/dnd-kit) | MIT | Dragging cards on the order board. |
| Draco and Basis decoders (from three.js) | Apache-2.0 | `apps/editor/public/decoders`. |
| [pdf.js](https://github.com/mozilla/pdf.js) (npm `pdfjs-dist` 6.5.438, legacy build) (c) Mozilla | Apache-2.0 (`apps/editor/public/decoders/pdfjs/LICENSE`) | Draws the chosen page of a floor plan PDF into a picture in the browser (`apps/editor/lib/plan-pdf.ts`); the PDF is not uploaded. Its worker and the files it loads are served from `apps/editor/public/decoders/pdfjs/`, with their licences beside them: OpenJPEG (BSD 2-Clause), PDFium's JBIG2 decoder (BSD 3-Clause), qcms (MIT), Foxit fonts (BSD-style), Liberation fonts (OFL 1.1), Adobe CMaps (BSD 3-Clause). |
| Icons: Lucide (ISC), Material Design Icons, Carbon, IconPark (Apache-2.0), Phosphor, Charm, Qlementine (MIT) | see left | `apps/editor/lib/icons.json`, only the icons in use. |
| [Poly Haven](https://polyhaven.com/license) models and textures | CC0 | `CC0_ASSETS.md`. Veneers are recoloured. |
| Marble, quartz, granite and terrazzo pictures | own work | Drawn by `scripts/fetch-cc0-assets.py`. |

Removed from the upstream editor: every third-party plugin (two had no license), 147 furniture models and all
textures, sounds and HDR images without credits, and every address the app loaded assets from at run time
(the upstream project's site and cloud storage, gstatic, jsDelivr, api.iconify.design). The running app talks
only to its own server, and to your GPU server if you connect one.

## Before selling

- The interface pictures in `apps/editor/public/icons` come with the upstream repository under its MIT license,
  without separate credits.
- One rarely used tool (3D-print export) still has a jsDelivr fallback; Kitchen Studio does not offer it.

## WoodworkingShop license

MIT License. Copyright (c) 2026 Ryair

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
IN THE SOFTWARE.

## Licence check

On 2026-11-25 the licence of every package the app depends on was read from its package file. All are MIT, ISC,
BSD, Apache-2.0, 0BSD, Unlicense, OFL (the Geist font), CC-BY-4.0 (caniuse data), MPL-2.0 (web-ifc, lightningcss, used
unchanged) or LGPL-3.0 (libvips inside sharp, not part of the server bundle). `agentation`, a developer tool from
upstream under PolyForm Shield, was removed: that licence forbids use in competing products.

The 35 models under `apps/editor/public/items/ks` are drawn by `scripts/make-furniture.py` and belong to this project.
