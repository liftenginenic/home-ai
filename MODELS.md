# AI models for the gaming PC (RTX 5070 Ti, 16 GB)

Everything here runs on your own PC. Nothing goes to the internet except the one-time download.
In the app, tap the status bar at the top (it says "Online · …") to switch between these.

## Chat, coding and photos (Ollama)

Update Ollama first (system tray icon → Check for updates). Then open a terminal on the PC and run:

```
ollama pull huihui_ai/Qwen3.8-abliterated:27b-q2_K
ollama pull gemma4:12b
ollama pull devstral-small-2
ollama pull qwen3.5:9b
```

| Job | Model | Size | Notes |
|---|---|---|---|
| Everyday chat | huihui_ai/Qwen3.8-abliterated:27b-q2_K | about 10 GB | Your default. Uncensored. |
| Quick chat | gemma4:12b | about 8 GB | Faster for simple questions. |
| Coding | devstral-small-2 | about 15 GB | Strongest coder that fits 16 GB. Needs Ollama 0.13.3 or newer. Close games first. |
| Photos and screenshots | qwen3.5:9b | about 7 GB | The app sends photos here automatically when the main model can't see. |

Only one of these sits on the graphics card at a time. The app frees the old one when you switch.

## Pictures and designs (ComfyUI)

Download these inside ComfyUI with its Manager (Manager → Model Manager → search the name),
or from the model's official Hugging Face page. Pick the small versions listed, so they fit 16 GB.

| Job | Model | Version for 16 GB |
|---|---|---|
| All-round pictures and editing with reference images | FLUX 3 Klein | NVFP4 |
| Posters, ads, UI mockups, anything with text in it | Ming-Image-0.2-Design | int8 |
| Fast drafts | Z-Image-Turbo | NVFP4 |

ComfyUI and Ollama share the same graphics card. If a picture is slow, use "Free up PC" in the app menu first.

## Waiting for

Qwen 4 is out, but only as a 35B model that is too big for 16 GB (24 GB+ downloads). When Qwen releases a
Qwen 4 27B or smaller, it should replace the everyday chat model.
