# MediaPipe 本机人脸检测依赖

Copyright Google LLC / The MediaPipe Authors. 保留上游许可证，见同目录 LICENSE。

- JavaScript/WASM: @mediapipe/tasks-vision 0.10.14，来自 https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/ 。未修改下载的库文件。
- 模型：BlazeFace Short Range float16，来自 https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite 。
- 模型卡：https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20%28Short%20Range%29.pdf ，列明 Apache License 2.0。
- 空间橱窗使用人脸框中心推算视点，不存储摄像头视频，也不将摄像头内容上传。
- 导演台新增姿势图识别模型：pose_landmarker_lite.task（float16/1），来源 https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task 。在本机处理用户主动上传的图片。
- 姿势模型卡：https://storage.googleapis.com/mediapipe-assets/Model%20Card%20BlazePose%20GHUM%203D.pdf ，列明 Apache License 2.0。
