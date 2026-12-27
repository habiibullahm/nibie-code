import { ImageResponse } from "next/og";
import { logoBodyPath, logoFoldPath, logoViewBox } from "@/lib/config/logo-mark";
import { darkPalette } from "@/lib/theme/palette";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: darkPalette.chatAccentOnLight }}>
      <svg width="108" height="108" viewBox={logoViewBox}>
        <path d={logoBodyPath} fill={darkPalette.paper} fillRule="evenodd" />
        <path d={logoFoldPath} fill={darkPalette.paper} fillRule="evenodd" />
      </svg>
    </div>,
    size,
  );
}
