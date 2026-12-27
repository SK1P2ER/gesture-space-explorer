# hand_landmarker.v1.task

The MediaPipe Hand Landmarker model by Google, unmodified:
https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
(scripts/copy-mediapipe-assets.mjs checks its SHA-256).

Licensed under the Apache License, Version 2.0: see LICENSE-Apache-2.0.txt in this folder, or
https://www.apache.org/licenses/LICENSE-2.0. Code is MIT (LICENSE); original SK1P2ER 3D models are CC BY 4.0.
Other third-party components retain their own licenses; see ../../ASSETS.md.

# hand_landmarker.lite.v1.task

Local experimental package for CPU comparison. It combines Google MediaPipe
Lite tensor data with matching normalization metadata and labels from the
Full task above. The original tensor buffers were preserved. This is a
modified archive prepared for the lab. Review its sources and distribution
terms before any release.

| Input | SHA-256 |
| --- | --- |
| palm_detection_lite.tflite | e9a4aaddf90dda56a87235303cf00e4c2d3fb28725f68fd88772997dac905c18 |
| hand_landmark_lite.tflite | d7fde8ac11f8ce03f8663775bfc323f4fc9f2a38062b4f4efa142874ef5b2a48 |
