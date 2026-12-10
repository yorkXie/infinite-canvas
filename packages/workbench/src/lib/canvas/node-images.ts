import { nanoid } from "nanoid";
import type { CanvasImageModel, CanvasNodeData, CanvasNodeImage, CanvasNodeMetadata } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { UploadedImage } from "@workbench/services/image-storage";
import { fitImageInNode } from "./canvas-node-size";

export function imageSlot(image: Omit<UploadedImage, "url"> & { url?: string }, id: string, imageModel?: CanvasImageModel, createdAt?: number): CanvasNodeImage {
    return { id, content: image.url ?? "", storageKey: image.storageKey, status: "success", naturalWidth: image.width, naturalHeight: image.height, bytes: image.bytes, mimeType: image.mimeType, ...imageModel, createdAt };
}

export function imageMetadata(image: Omit<UploadedImage, "url"> & { url?: string }, imageModel?: CanvasImageModel, createdAt?: number): CanvasNodeMetadata {
    return imageGroupMetadata([imageSlot(image, nanoid(), imageModel, createdAt)]);
}

export function imageResultSlots(images: readonly (Omit<UploadedImage, "url"> & { url?: string })[], imageModel: CanvasImageModel, createdAt: number, batchId = nanoid(), slotId = batchId): CanvasNodeImage[] {
    return images.map((image, index) => imageSlot(image, index === 0 ? slotId : `${batchId}-result-${index + 1}`, imageModel, createdAt));
}

export function imageGroupMetadata(images: CanvasNodeImage[]): CanvasNodeMetadata {
    return { ...primaryImageFields(images[0]), status: "success", images };
}

export function primaryImageFields(image?: CanvasNodeImage) {
    return { primaryImageId: image?.id, content: image?.content, storageKey: image?.storageKey, naturalWidth: image?.naturalWidth, naturalHeight: image?.naturalHeight, bytes: image?.bytes, mimeType: image?.mimeType };
}

export function currentNodeImage(meta?: { primaryImageId?: string; storageKey?: string; content?: string; images?: readonly CanvasNodeImage[] }) {
    if (!meta?.images?.length) return;
    const matches = (image: CanvasNodeImage) => meta.storageKey ? image.storageKey === meta.storageKey : Boolean(meta.content && image.content === meta.content);
    return meta.images.find((image) => image.id === meta.primaryImageId && matches(image)) ?? meta.images.find(matches);
}

export function savedNodeImages(meta?: CanvasNodeMetadata): CanvasNodeImage[] {
    const images = meta?.images?.filter((image) => image.storageKey || image.content) ?? [];
    if (!meta?.storageKey && !meta?.content) return images;
    const primary = currentNodeImage(meta);
    if (primary) return [primary, ...images.filter((image) => image.id !== primary.id)];
    // 单图节点可能只在节点本身保存了原件。
    const item: CanvasNodeImage = { id: nanoid(), status: "success", content: meta.content ?? "", storageKey: meta.storageKey,
        naturalWidth: meta.naturalWidth ?? 0, naturalHeight: meta.naturalHeight ?? 0, bytes: meta.bytes ?? 0, mimeType: meta.mimeType ?? "" };
    return [item, ...images];
}

/** 同一请求的图片保留回包顺序，整组置顶。恢复时按完成时间和手动置顶时间保留更新的图片。 */
export function completeBatchImages(node: CanvasNodeData, results: CanvasNodeImage[], options: { allowNewSlot?: boolean; recovered?: boolean } = {}): CanvasNodeData {
    const [image] = results;
    if (!image) return node;
    const previous = node.metadata?.images ?? [];
    const slot = previous.find((item) => item.id === image.id);
    if (!slot && !options.allowNewSlot) return node;
    if (options.recovered && slot?.status === "success" && slot.storageKey && slot.storageKey === image.storageKey) return node;

    const newer: CanvasNodeImage[] = [];
    const others: CanvasNodeImage[] = [];
    const resultIds = new Set(results.map((item) => item.id));
    for (const item of previous) {
        if (resultIds.has(item.id)) continue;
        const movedAt = item.promotedAt ?? item.createdAt;
        if (options.recovered && image.createdAt !== undefined && movedAt !== undefined && movedAt > image.createdAt && (item.storageKey || item.content)) newer.push(item);
        else others.push(item);
    }
    const images = [...newer, ...results, ...others];
    const primary = images[0];
    const metadata = { ...node.metadata, images };
    if (primary.id === node.metadata?.primaryImageId && primary.id !== image.id) return { ...node, metadata };
    return { ...node, ...fitImageInNode(node, primary.naturalWidth, primary.naturalHeight), metadata: { ...metadata, ...primaryImageFields(primary) } };
}
