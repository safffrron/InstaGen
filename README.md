# InstaGen

Project page for **InstaGen: Group-Shared Importance Sampling for Fast Video Generation**
(Kislay Aditya Oj, Kumar Krishna Agrawal, Sri Surya Varma Datla, Aditya Desai), [arXiv:2611.08610](https://arxiv.org/abs/2611.08610).

The page is a static site: open `index.html` through any web server, for example

```bash
python3 -m http.server 8000
```

and visit <http://localhost:8000>. GitHub Pages serves it as is (the `.nojekyll` file turns off Jekyll).

## Layout

| Path | What it holds |
|---|---|
| `index.html` | the page |
| `assets/css/site.css` | styles, including the light and dark themes |
| `assets/js/` | one module per interactive figure, plus shared helpers |
| `assets/data/` | the numbers behind the figures, written by `tools/prepare_assets.py` |
| `assets/video/` | the comparison videos (Wan2.1-T2V-1.3B, 720p, 81 frames) and their posters |
| `tools/prepare_assets.py` | rebuilds `assets/data` and `assets/video` from the research archive |

Every number on the page traces to a run: `tools/prepare_assets.py` reads the run ledgers and
summary tables and records where each figure's data came from in `assets/data/*.json`.
