import React, { useId, useRef, useState } from "react";
import { Image, Upload, X } from "lucide-react";
import { Button, Input } from "@kb/ui";
import { PROFILE_IMAGE_MAX_BYTES, PROFILE_IMAGE_MAX_SIDE } from "@kb/validations";

const maxSourceBytes = 15 * 1024 * 1024;
const acceptedTypes = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const asDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
  reader.readAsDataURL(blob);
});
const encode = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("No se pudo comprimir la imagen")), "image/jpeg", quality);
});

export async function compressProfileImage(file: File, maxSide: number): Promise<string> {
  if (!acceptedTypes.includes(file.type)) throw new Error("Elegí una imagen JPG, PNG, WebP o AVIF.");
  if (file.size > maxSourceBytes) throw new Error("El archivo original no puede superar los 15 MB.");
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("No se pudo abrir la imagen."));
      image.src = objectUrl;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height || width * height > 50_000_000) throw new Error("La imagen tiene demasiados píxeles.");
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Este navegador no puede procesar imágenes.");
    let ratio = Math.min(1, maxSide / Math.max(width, height), PROFILE_IMAGE_MAX_SIDE / Math.max(width, height));
    for (let attempt = 0; attempt < 9; attempt++) {
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.58, 0.45]) {
        const blob = await encode(canvas, quality);
        if (blob.size <= PROFILE_IMAGE_MAX_BYTES) return await asDataUrl(blob);
      }
      ratio *= 0.78;
    }
    throw new Error("No se pudo reducir la imagen al límite de 160 KB.");
  } finally { URL.revokeObjectURL(objectUrl); }
}

type Props = {
  label: string;
  value?: string;
  maxSide: number;
  variant?: "avatar" | "cover" | "photo";
  disabled?: boolean;
  clearFallback?: boolean;
  onChange: (value: string) => void;
  onProcessing: (processing: boolean) => void;
};
export function ProfileImageInput({ label, value = "", maxSide, variant = "photo", disabled, clearFallback, onChange, onProcessing }: Props) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [brokenSource, setBrokenSource] = useState("");
  const embedded = value.startsWith("data:image/jpeg;base64,");
  const preview = (embedded || value.startsWith("https://")) && value !== brokenSource;
  const size = embedded ? Math.round((value.split(",")[1]?.length || 0) * 3 / 4 / 1024) : undefined;
  return (
    <div className="profile-image-field" role="group" aria-labelledby={id}>
      <strong id={id} className="profile-image-label">{label}</strong>
      <div className="profile-image-editor">
        <div className={`profile-image-preview profile-image-preview-${variant}`}>
          {preview ? <img src={value} alt={`Vista previa de ${label.toLowerCase()}`} onError={() => setBrokenSource(value)} /> : <Image size={24} strokeWidth={1.5} />}
        </div>
        <div className="profile-image-controls">
          <input ref={fileRef} type="file" accept={acceptedTypes.join(",")} aria-label={`Archivo para ${label.toLowerCase()}`} hidden disabled={busy || disabled}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setBusy(true); setError(""); onProcessing(true);
              try { onChange(await compressProfileImage(file, maxSide)); }
              catch (e) { setError(e instanceof Error ? e.message : "Error al procesar la imagen."); }
              finally { setBusy(false); onProcessing(false); }
            }} />
          <div className="profile-image-buttons">
            <Button type="button" variant="outline" size="sm" disabled={busy || disabled} onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> {busy ? "Comprimiendo…" : value ? "Reemplazar" : "Subir imagen"}
            </Button>
            {(value || clearFallback) && <Button type="button" variant="ghost" size="sm" disabled={busy || disabled} onClick={() => { onChange(""); setError(""); }}><X size={15} /> Quitar imagen</Button>}
          </div>
          <span className="profile-image-detail" role="status">{busy ? "Reduciendo resolución y peso…" : embedded ? `Imagen comprimida · ${size} KB` : "JPG, PNG, WebP o AVIF · hasta 160 KB una vez comprimida"}</span>
          <Input aria-label={`URL de ${label.toLowerCase()}`} placeholder={embedded ? "O pegar URL HTTPS para reemplazar" : "O usar una URL HTTPS"} value={embedded ? "" : value} disabled={busy || disabled} onChange={(e) => { onChange(e.target.value); setError(""); }} />
        </div>
      </div>
      {error && <p className="profile-image-error" role="alert">{error}</p>}
    </div>
  );
}
