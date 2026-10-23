import { ImageResponse } from "next/og";

export const alt = "Kōkua Counter: fund a meal for a Hawaiʻi student";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The card shown when the site is shared. Text only, so it needs no network fetches or font files.
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(150deg, #0a4d63 0%, #08304a 100%)",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, letterSpacing: 4, textTransform: "uppercase", color: "#fbcf4a" }}>
          Meals for students across Hawaiʻi
        </div>
        <div style={{ display: "flex", marginTop: 28, fontSize: 104, fontWeight: 700, lineHeight: 1.05 }}>Kokua Counter</div>
        <div style={{ display: "flex", marginTop: 32, fontSize: 40, color: "#d8ecf2", maxWidth: 900 }}>
          A good meal can change the shape of a day.
        </div>
        <div style={{ display: "flex", marginTop: 56, height: 12, width: 220, background: "#de3b2b", borderRadius: 6 }} />
      </div>
    ),
    size,
  );
}
