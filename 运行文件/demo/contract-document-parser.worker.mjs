/*
 * 隔离解析 Worker：只接收 ArrayBuffer，不访问 DOM、页面状态或网络上传接口。
 * 解析结果或安全错误通过 postMessage 返回；主线程在完成、超时或取消后终止 Worker。
 */
import {
  DocumentParseError,
  parsePdfBuffer,
  readDocxDocumentXml,
  serializeParseError,
} from "./contract-document-parser.mjs";

function post(id, payload) {
  self.postMessage({ id, ...payload });
}

self.addEventListener("message", async (event) => {
  const data = event?.data;
  const id = data?.id;
  if (!data || id !== 1) return;

  try {
    if (!(data.arrayBuffer instanceof ArrayBuffer)) {
      throw new DocumentParseError(
        "FILE_READ_FAILED",
        "隔离 Worker 未收到有效的文件数据，请重新选择文件。",
      );
    }
    let result;
    if (data.extension === "pdf") {
      result = await parsePdfBuffer(data.arrayBuffer);
    } else if (data.extension === "docx") {
      // 只返回正文 XML；文字提取由主线程用标准 DOMParser 完成。
      result = await readDocxDocumentXml(data.arrayBuffer);
    } else {
      throw new DocumentParseError(
        "FILE_TYPE_UNSUPPORTED",
        "隔离 Worker 只接受 PDF 或 .docx；TXT 请按 UTF-8 在页面读取。",
      );
    }
    post(id, { ok: true, result });
  } catch (error) {
    post(id, { ok: false, error: serializeParseError(error) });
  }
});
