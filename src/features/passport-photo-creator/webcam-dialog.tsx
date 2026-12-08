"use client";

import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function cameraErrorMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Camera access was blocked. Allow the camera in your browser's site settings, then try again.";
  if (name === "NotFoundError") return "No camera was found on this device.";
  if (name === "NotReadableError") return "The camera is being used by another app. Close that app and try again.";
  return "The camera couldn't start. You can upload a photo instead.";
}

interface WebcamDialogProps {
  onCapture: (canvas: HTMLCanvasElement) => void;
  onClose: () => void;
  /** "environment" asks for the back camera, which suits documents. The front camera's preview is mirrored, like a mirror. */
  facing?: "user" | "environment";
  title?: string;
  description?: string;
}

/** Mount only while open, so the camera is released as soon as the dialog closes. */
export function WebcamDialog({
  onCapture,
  onClose,
  facing = "user",
  title = "Take a photo",
  description = "Face the camera against a plain background, with even light. The picture stays on this device.",
}: WebcamDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(cameraErrorMessage(reason));
      });
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
    // The camera is chosen once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The dialog's portal mounts the video after the camera may have started, so attach from both sides.
  function attachVideo(video: HTMLVideoElement | null) {
    videoRef.current = video;
    if (video && streamRef.current) video.srcObject = streamRef.current;
  }

  function capture() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    onCapture(canvas);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={title}
      description={description}
      className="max-w-2xl"
    >
      {error ? (
        <p role="alert" className="rounded-lg bg-subtle p-4 text-sm">
          {error}
        </p>
      ) : (
        <video
          ref={attachVideo}
          autoPlay
          muted
          playsInline
          aria-label="Camera preview"
          onLoadedMetadata={() => setReady(true)}
          className={cn("aspect-video w-full rounded-lg bg-black object-contain", facing === "user" && "-scale-x-100")}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!ready || error !== null} onClick={capture}>
          <Camera aria-hidden="true" />
          Capture
        </Button>
      </div>
    </Dialog>
  );
}
