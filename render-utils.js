export function computeRenderDimensions(naturalWidth, naturalHeight, maxLongEdge) {
  const edge = Number(maxLongEdge);
  if (!Number.isFinite(edge) || edge < 64) {
    throw new Error("输出长边设置无效");
  }
  if (!naturalWidth || !naturalHeight) {
    return { width: edge, height: edge };
  }

  const inputRatio = naturalWidth / naturalHeight;
  let width = inputRatio >= 1 ? edge : Math.round(edge * inputRatio);
  let height = inputRatio >= 1 ? Math.round(edge / inputRatio) : edge;
  width = Math.max(64, Math.floor(width / 8) * 8);
  height = Math.max(64, Math.floor(height / 8) * 8);
  return { width, height };
}

// Seedream 输出尺寸：按输入图宽高比算显式 "WxH"（长边对齐档位），解决在线平台的横向压缩。
// 宽高取 16 的倍数；返回 Seedream size 字段需要的字符串。
// Seedream 5.0 Pro 对输出面积有硬上下限（92.16 万 ~ 462.422 万像素）及宽高比限制（1:16 ~ 16:1），超出会报 400。
export const SEEDREAM_MIN_AREA = 921_600;
export const SEEDREAM_MAX_AREA = 4_624_220;
export const SEEDREAM_MAX_ASPECT_RATIO = 16;
// Seedream 参考图上限：总像素 3600 万、单边 6000px、单图文件体积需控制在 10 MB 以内（base64 膨胀约 4/3，原始文件 7 MB 起自动压缩）。
export const SEEDREAM_MAX_IMAGE_PIXELS = 36_000_000;
export const SEEDREAM_MAX_IMAGE_EDGE = 6000;
export const SEEDREAM_MAX_IMAGE_FILE_BYTES = 7 * 1024 * 1024;
export const SEEDREAM_MAX_IMAGE_DATA_URL_LENGTH = 9_500_000;

export function computeSeedreamSize(naturalWidth, naturalHeight, longEdge) {
  const edge = Number(longEdge);
  if (!Number.isFinite(edge) || edge < 256) {
    throw new Error("输出长边设置无效");
  }
  const round16 = (n) => Math.max(256, Math.round(n / 16) * 16);
  const ceil16 = (n) => Math.max(256, Math.ceil(n / 16) * 16);
  const floor16 = (n) => Math.max(256, Math.floor(n / 16) * 16);

  let width;
  let height;
  if (!naturalWidth || !naturalHeight) {
    width = round16(edge);
    height = round16(edge);
  } else {
    const rawRatio = naturalWidth / naturalHeight;
    const ratio = Math.min(SEEDREAM_MAX_ASPECT_RATIO, Math.max(1 / SEEDREAM_MAX_ASPECT_RATIO, rawRatio));
    if (ratio >= 1) {
      width = edge;
      height = Math.round(edge / ratio);
    } else {
      height = edge;
      width = Math.round(edge * ratio);
    }
    width = round16(width);
    height = round16(height);
  }

  // 面积低于下限时等比放大到下限以上（保持宽高比，向上取 16 的倍数确保不低于 921,600）
  if (width * height < SEEDREAM_MIN_AREA) {
    const scale = Math.sqrt(SEEDREAM_MIN_AREA / (width * height));
    width = ceil16(width * scale);
    height = ceil16(height * scale);
  }

  // 面积超限时等比缩到上限以内（保持宽高比，向下取 16 的倍数确保不超）
  if (width * height > SEEDREAM_MAX_AREA) {
    const scale = Math.sqrt(SEEDREAM_MAX_AREA / (width * height));
    width = floor16(width * scale);
    height = floor16(height * scale);
  }

  // 兜底确保取整后宽高比仍严格在 [1:16, 16:1] 内且不低于面积下限
  if (width / height > SEEDREAM_MAX_ASPECT_RATIO) {
    width = floor16(height * SEEDREAM_MAX_ASPECT_RATIO);
    if (width * height < SEEDREAM_MIN_AREA) {
      height = ceil16(height + 16);
      width = floor16(height * SEEDREAM_MAX_ASPECT_RATIO);
    }
  } else if (height / width > SEEDREAM_MAX_ASPECT_RATIO) {
    height = floor16(width * SEEDREAM_MAX_ASPECT_RATIO);
    if (width * height < SEEDREAM_MIN_AREA) {
      width = ceil16(width + 16);
      height = floor16(width * SEEDREAM_MAX_ASPECT_RATIO);
    }
  }

  return `${width}x${height}`;
}

export function getExecutionError(entry) {
  const status = entry?.status;
  const messages = Array.isArray(status?.messages) ? status.messages : [];
  for (const message of messages) {
    if (!Array.isArray(message) || message[0] !== "execution_error") continue;
    const detail = message[1] || {};
    return detail.exception_message
      || detail.exception_type
      || `节点 ${detail.node_type || detail.node_id || "未知"} 执行失败`;
  }
  if (status?.status_str === "error") return "ComfyUI 工作流执行失败";
  return "";
}

export function collectOutputImages(entry) {
  const images = [];
  for (const output of Object.values(entry?.outputs || {})) {
    for (const image of output.images || []) {
      if (image?.filename) images.push(image);
    }
  }
  return images;
}

export function formatComfyError(data, fallbackMessage) {
  const messages = [];
  if (data?.error?.message) messages.push(data.error.message);
  else if (typeof data?.error === "string") messages.push(data.error);
  if (data?.message) messages.push(data.message);

  for (const [nodeId, detail] of Object.entries(data?.node_errors || {})) {
    const nodeMessages = (detail?.errors || [])
      .map((error) => error?.message || error?.details)
      .filter(Boolean);
    const classType = detail?.class_type ? ` ${detail.class_type}` : "";
    if (nodeMessages.length) {
      messages.push(`节点 ${nodeId}${classType}：${nodeMessages.join("；")}`);
    }
  }

  return [...new Set(messages)].join("；") || fallbackMessage;
}
