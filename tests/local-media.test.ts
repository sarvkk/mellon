import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  extractLocalImagePath,
  getLocalMediaBasename,
  isLocalMediaUrl,
  toLocalMediaUrl,
} from "@/lib/local-media";
import { resolveAllowedLocalImage } from "@/lib/local-media-server";
import {
  deliverAnnotatedImage,
  openImageAnnotator,
  subscribeAnnotatedImageDelivery,
  subscribeImageAnnotatorOpen,
} from "@/lib/image-annotator-bus";

test("extractLocalImagePath parses file:// and absolute image paths while ignoring remote/non-image URLs", () => {
  assert.equal(
    extractLocalImagePath("file:///home/sarvkk/.gemini/brain/diagram.jpg"),
    "/home/sarvkk/.gemini/brain/diagram.jpg",
  );
  assert.equal(
    extractLocalImagePath("file:///home/sarvkk/my%20images/stack%20diagram.PNG"),
    "/home/sarvkk/my images/stack diagram.PNG",
  );
  assert.equal(
    extractLocalImagePath("/home/sarvkk/diagram.webp"),
    "/home/sarvkk/diagram.webp",
  );
  assert.equal(
    extractLocalImagePath("file:///C:/Users/dev/chart.png"),
    "C:/Users/dev/chart.png",
  );

  // Remote, data, API, SVG, and non-image links must return null.
  assert.equal(extractLocalImagePath("https://example.com/a.png"), null);
  assert.equal(extractLocalImagePath("http://localhost:3000/a.png"), null);
  assert.equal(extractLocalImagePath("data:image/png;base64,abc"), null);
  assert.equal(extractLocalImagePath("/api/media?path=%2Ftmp%2Fa.png"), null);
  assert.equal(extractLocalImagePath("file:///home/sarvkk/notes.md"), null);
  assert.equal(extractLocalImagePath("file:///home/sarvkk/vector.svg"), null);
  assert.equal(extractLocalImagePath("relative/image.png"), null);

  const mediaUrl = toLocalMediaUrl("/home/sarvkk/my diagram.jpg");
  assert.equal(isLocalMediaUrl(mediaUrl), true);
  assert.equal(getLocalMediaBasename(mediaUrl), "my diagram.jpg");
});

test("resolveAllowedLocalImage enforces allowed roots, extensions, and blocks symlink escapes", async () => {
  const allowedDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-media-allowed-"));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "mellon-media-outside-"));

  const validImg = path.join(allowedDir, "diagram.png");
  const svgFile = path.join(allowedDir, "vector.svg");
  const outsideImg = path.join(outsideDir, "secret.png");
  const symlinkEscape = path.join(allowedDir, "escape.png");

  fs.writeFileSync(validImg, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  fs.writeFileSync(svgFile, "<svg></svg>", "utf8");
  fs.writeFileSync(outsideImg, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.symlinkSync(outsideImg, symlinkEscape);

  try {
    const okRes = await resolveAllowedLocalImage(validImg, [allowedDir]);
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.mimeType, "image/png");
      assert.equal(okRes.size, 8);
      assert.ok(okRes.etag.startsWith('W/"'));
    }

    const svgRes = await resolveAllowedLocalImage(svgFile, [allowedDir]);
    assert.equal(svgRes.ok, false);
    if (!svgRes.ok) assert.equal(svgRes.status, 415);

    const outsideRes = await resolveAllowedLocalImage(outsideImg, [allowedDir]);
    assert.equal(outsideRes.ok, false);
    if (!outsideRes.ok) assert.equal(outsideRes.status, 403);

    const escapeRes = await resolveAllowedLocalImage(symlinkEscape, [allowedDir]);
    assert.equal(escapeRes.ok, false);
    if (!escapeRes.ok) assert.equal(escapeRes.status, 403);

    const missingRes = await resolveAllowedLocalImage(path.join(allowedDir, "nope.jpg"), [allowedDir]);
    assert.equal(missingRes.ok, false);
    if (!missingRes.ok) assert.equal(missingRes.status, 404);
  } finally {
    fs.rmSync(allowedDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test("image annotator bus dispatches open and delivery events and unsubscribes cleanly", () => {
  assert.equal(openImageAnnotator({ src: "/api/media?path=%2Ftmp%2Fa.png" }), false);

  const opened: string[] = [];
  const unsubOpen = subscribeImageAnnotatorOpen((req) => opened.push(req.src));
  assert.equal(openImageAnnotator({ src: "/api/media?path=%2Ftmp%2Fa.png", alt: "Stack" }), true);
  assert.deepEqual(opened, ["/api/media?path=%2Ftmp%2Fa.png"]);
  unsubOpen();
  assert.equal(openImageAnnotator({ src: "/api/media?path=%2Ftmp%2Fb.png" }), false);

  const delivered: string[] = [];
  const unsubDeliver = subscribeAnnotatedImageDelivery((d) =>
    delivered.push(`${d.mode}:${d.attachment.name}:${d.note ?? ""}`),
  );
  assert.equal(
    deliverAnnotatedImage({
      mode: "send",
      note: "What is layer 3?",
      attachment: { name: "annotated-stack.png", mimeType: "image/png", size: 123, data: "AAAA" },
    }),
    true,
  );
  assert.deepEqual(delivered, ["send:annotated-stack.png:What is layer 3?"]);
  unsubDeliver();
  assert.equal(
    deliverAnnotatedImage({
      mode: "attach",
      attachment: { name: "annotated-stack.png", mimeType: "image/png", size: 123, data: "AAAA" },
    }),
    false,
  );
});
