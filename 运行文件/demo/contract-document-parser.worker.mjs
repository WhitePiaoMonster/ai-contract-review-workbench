/*
 * 隔离解析 Worker：只接收 ArrayBuffer，不访问 DOM、页面状态或网络上传接口。
 * 解析结果或安全错误通过 postMessage 返回；主线程在完成、超时或取消后终止 Worker。
 * 本 Worker 是实际解析入口：PDF 默认启用文字层优先 + 扫描页本机 OCR。
 */
import {
  DocumentParseError,
  parseImageBuffer,
  parsePdfBuffer,
  readDocxDocumentXml,
  serializeParseError,
} from "./contract-document-parser.mjs";

let activeController = null;

function post(id, payload) {
  self.postMessage({ id, ...payload });
}

self.addEventListener("message", async (event) => {
  const data = event?.data;
  const id = data?.id;
  if (!data) return;

  if (data.type === "abort") {
    try {
      activeController?.abort();
    } catch {
      // 已中止时忽略。
    }
    return;
  }
  if (id !== 1) return;

  const controller = new AbortController();
  activeController = controller;
  try {
    if (!(data.arrayBuffer instanceof ArrayBuffer)) {
      throw new DocumentParseError(
        "FILE_READ_FAILED",
        "隔离 Worker 未收到有效的文件数据，请重新选择文件。",
      );
    }
    let result;
    if (data.extension === "pdf") {
      // 实际入口默认启用 OCR；纯文字 PDF 不会创建 OCR worker。
      result = await parsePdfBuffer(data.arrayBuffer, {
        ocr: true,
        signal: controller.signal,
      });
    } else if (data.extension === "docx") {
      // 只返回正文 XML；文字提取由主线程用标准 DOMParser 完成。
      result = await readDocxDocumentXml(data.arrayBuffer);
    } else if (
      data.extension === "png" ||
      data.extension === "jpg" ||
      data.extension === "jpeg"
    ) {
      result = await parseImageBuffer(data.arrayBuffer, {
        extension: data.extension,
        signal: controller.signal,
      });
    } else {
      throw new DocumentParseError(
        "FILE_TYPE_UNSUPPORTED",
        "隔离 Worker 只接受 PDF、.docx、PNG 或 JPG/JPEG；旧版 .doc 只通过同源本机服务处理。",
      );
    }
    post(id, { ok: true, result });
  } catch (error) {
    post(id, { ok: false, error: serializeParseError(error) });
  } finally {
    if (activeController === controller) activeController = null;
  }
});
