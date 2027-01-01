# Third-party parts

| Part | Where | Source and licence |
|---|---|---|
| YAMNet sound model, unmodified | `server/sound/model/yamnet.tflite` | Google, published with MediaPipe: `https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite`. Apache License 2.0, copy in `server/sound/model/LICENSE`. SHA-256 `4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf` |
| Names of the 521 sound classes | inside the model file | From the AudioSet ontology by Google Inc., CC BY-SA 4.0 (<https://creativecommons.org/licenses/by-sa/4.0/>), <https://research.google.com/audioset/> |
| Label font | `server/picture/font.mjs` | Rendered from DejaVu Sans Mono Bold; Bitstream Vera and DejaVu licence, free to embed and redistribute |

Not included, but used at run time:

- **ffmpeg** is a separate program under its own licence (GPL or LGPL, depending on the build). When there is none, the plugin can download the official [imageio-ffmpeg](https://pypi.org/project/imageio-ffmpeg/) package from PyPI after the person agreed.

Idea, not code:

- **[earshot](https://github.com/Leonxlnx/earshot)** by Leon Lin (MIT) showed how useful it is when Claude can hear a sound track and check it against the cuts. Super Mz shares the goal and none of the code: it runs without Python and without a separate model download.
- The beat tracker follows the dynamic programming method of Daniel P. W. Ellis, "Beat Tracking by Dynamic Programming", Journal of New Music Research 36(1), 2007.
