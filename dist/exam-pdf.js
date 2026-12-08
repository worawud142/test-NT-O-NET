"use strict";

(() => {
  // PDF dimensions are in points. Render Thai shaping through the browser at 216 dpi.
  const width = 595.28;
  const height = 841.89;
  const scale = 3;
  const margin = 45;
  const bottom = height - 60;
  const fontStack = '"Noto Sans Thai", "Leelawadee UI", Thonburi, Tahoma, sans-serif';
  const wordSegmenter = new Intl.Segmenter("th", { granularity: "word" });
  const characterSegmenter = new Intl.Segmenter("th", { granularity: "grapheme" });

  function wrap(ctx, text, limit) {
    const rows = [];
    for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
      let row = "";
      for (const { segment } of wordSegmenter.segment(paragraph)) {
        if (ctx.measureText(row + segment).width <= limit) {
          row += segment;
          continue;
        }
        if (row.trim()) rows.push(row.trimEnd());
        row = "";
        // This handles long tokens such as URLs without splitting a Thai character cluster.
        for (const { segment: character } of characterSegmenter.segment(segment.trimStart())) {
          if (row && ctx.measureText(row + character).width > limit) {
            rows.push(row);
            row = "";
          }
          row += character;
        }
      }
      rows.push(row.trimEnd());
    }
    return rows;
  }

  function paginate(ctx, content) {
    const pages = [[]];
    let y = 145;
    function nextPage() {
      pages.push([]);
      y = 89;
    }
    for (const { heading, lines, answerLines } of content) {
      ctx.font = "bold 12pt " + fontStack;
      const titleRows = wrap(ctx, heading, width - 2 * margin);
      ctx.font = "11pt " + fontStack;
      const detailRows = lines.flatMap(line => wrap(ctx, line, width - 2 * margin - 20));
      const rows = [
        ...titleRows.map(text => ({ text, bold: true, step: 22 })),
        ...detailRows.map(text => ({ text, indent: 18, step: 20 })),
        ...Array.from({ length: answerLines }, () => ({ rule: true, indent: 18, step: 23 })),
      ];
      const blockHeight = rows.reduce((sum, row) => sum + row.step, 0);
      if (y + blockHeight > bottom && pages.at(-1).length) nextPage();
      for (const row of rows) {
        if (y + row.step > bottom) nextPage();
        pages.at(-1).push({ ...row, y });
        y += row.step;
      }
      y += 12;
    }
    return pages;
  }

  function line(ctx, x1, y, x2, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.55;
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
  }

  function drawPage(ctx, canvas, paper, rows, page, count) {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width + 1, height + 1);
    ctx.fillStyle = "#111";
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.font = (page === 1 ? "bold 17pt " : "bold 12pt ") + fontStack;
    ctx.fillText(paper.title, margin, 62);
    if (page === 1) {
      ctx.font = "10.5pt " + fontStack;
      ctx.fillText(paper.subtitle, margin, 88);
      if (!paper.keyOnly) ctx.fillText("ชื่อ–นามสกุล _____________________________  ชั้น ______  เลขที่ ______", margin, 113);
      line(ctx, margin, 126, width - margin, "#777");
    } else {
      line(ctx, margin, 72, width - margin, "#777");
    }
    for (const row of rows) {
      const x = margin + (row.indent ?? 0);
      if (row.rule) {
        line(ctx, x, row.y, width - margin, "#888");
      } else {
        ctx.font = (row.bold ? "bold 12pt " : "11pt ") + fontStack;
        ctx.fillText(row.text, x, row.y);
      }
    }
    line(ctx, margin, height - 47, width - margin, "#aaa");
    ctx.font = "9pt " + fontStack;
    ctx.textAlign = "right";
    ctx.fillText("หน้า " + page + " / " + count, width - margin, height - 30);
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Unable to render PDF page")), "image/jpeg", 0.93);
    });
  }

  function packPdf(images, pixelWidth, pixelHeight) {
    const chunks = [];
    const offsets = [0];
    const encode = new TextEncoder();
    let length = 0;
    function write(chunk) {
      const bytes = typeof chunk === "string" ? encode.encode(chunk) : chunk;
      chunks.push(bytes);
      length += bytes.byteLength ?? bytes.size;
    }
    function object(id, ...data) {
      offsets[id] = length;
      write(id + " 0 obj\n");
      for (const chunk of data) write(chunk);
      write("\nendobj\n");
    }

    write("%PDF-1.4\n");
    write(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    const pageRefs = images.map((_, index) => (3 + index * 3) + " 0 R");
    object(2, "<< /Type /Pages /Count " + images.length + " /Kids [" + pageRefs.join(" ") + "] >>");
    for (const [index, image] of images.entries()) {
      const id = 3 + index * 3;
      object(id, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + width + " " + height + "] " +
        "/Resources << /XObject << /Im " + (id + 2) + " 0 R >> >> /Contents " + (id + 1) + " 0 R >>");
      const draw = "q " + width + " 0 0 " + height + " 0 0 cm /Im Do Q\n";
      object(id + 1, "<< /Length " + draw.length + " >>\nstream\n", draw, "endstream");
      object(id + 2, "<< /Type /XObject /Subtype /Image /Width " + pixelWidth + " /Height " + pixelHeight +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + image.size + " >>\nstream\n", image, "\nendstream");
    }
    const xref = length;
    write("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
    for (const offset of offsets.slice(1)) write(String(offset).padStart(10, "0") + " 00000 n \n");
    write("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(chunks, { type: "application/pdf" });
  }

  window.createExamPdf = async paper => {
    await document.fonts.ready;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("PDF canvas unavailable");
    const pages = paginate(context, paper.content);
    const images = [];
    for (const [index, rows] of pages.entries()) {
      images.push(await drawPage(context, canvas, paper, rows, index + 1, pages.length));
    }
    return packPdf(images, canvas.width, canvas.height);
  };
})();
