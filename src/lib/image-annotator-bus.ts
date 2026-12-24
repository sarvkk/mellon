import type { AcpAttachment } from "@/lib/acp/protocol";

export interface ImageAnnotatorRequest {
  src: string;
  alt?: string;
  /** Preferred export filename (e.g. when editing an attachment already in the composer). */
  filename?: string;
  /** When set, delivering the edited image replaces this composer attachment instead of adding one. */
  replaceAttachmentIndex?: number;
}

export interface AnnotatedImageDelivery {
  attachment: AcpAttachment;
  note?: string;
  mode: "attach" | "send";
  replaceAttachmentIndex?: number;
}

type OpenListener = (req: ImageAnnotatorRequest) => void;
type DeliverListener = (delivery: AnnotatedImageDelivery) => void;

const openListeners = new Set<OpenListener>();
const deliverListeners = new Set<DeliverListener>();

export function openImageAnnotator(req: ImageAnnotatorRequest): boolean {
  if (openListeners.size === 0) return false;
  for (const listener of openListeners) {
    listener(req);
  }
  return true;
}

export function subscribeImageAnnotatorOpen(listener: OpenListener): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

export function deliverAnnotatedImage(delivery: AnnotatedImageDelivery): boolean {
  if (deliverListeners.size === 0) return false;
  for (const listener of deliverListeners) {
    listener(delivery);
  }
  return true;
}

export function subscribeAnnotatedImageDelivery(listener: DeliverListener): () => void {
  deliverListeners.add(listener);
  return () => {
    deliverListeners.delete(listener);
  };
}
