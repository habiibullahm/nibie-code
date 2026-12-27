import { ImageResponse } from "next/og";
import { shareImageSize } from "@/lib/brand/share-image-meta";
import { getWordmark } from "@/lib/config/branding";
import { logoBodyColor, logoBodyPath, logoFoldColor, logoFoldPath, logoViewBox } from "@/lib/config/logo-mark";
import { darkPalette } from "@/lib/theme/palette";

// Bricolage Grotesque 600 outlines for the joined "NibieChat" wordmark, so share images need no bundled font file.
const wordmarkNibiePath = "M7.8 75V9H24.3L55.9 58.1H56.8L56 9H68.3V75H53.3L20.3 24H19.3L20.1 75ZM83.2 75V22.7H95.8V75ZM89.5 14.5Q85.7 14.5 83.7 12.9Q81.6 11.2 81.6 8.1Q81.6 5 83.7 3.4Q85.7 1.7 89.5 1.7Q93.5 1.7 95.5 3.3Q97.5 4.9 97.5 8.1Q97.5 11.2 95.5 12.9Q93.4 14.5 89.5 14.5ZM140 76.3Q135 76.3 131.4 74.3Q127.8 72.4 125.6 68.8Q123.3 65.2 122.3 60.2H120.5L120.6 75H110V49.3V4H122.6V20.9Q122.6 23.3 122.3 26.1Q122 28.9 121.5 31.8Q121 34.8 120.4 37.8H122.5Q123.8 33 126 29.3Q128.1 25.7 131.6 23.6Q135.1 21.5 140.2 21.5Q146.7 21.5 151.5 24.9Q156.2 28.4 158.8 34.5Q161.4 40.7 161.4 49.1Q161.4 57.3 158.9 63.4Q156.3 69.5 151.6 72.9Q146.8 76.3 140 76.3ZM136 65.9Q139.7 65.9 142.5 63.8Q145.3 61.7 146.8 57.9Q148.2 54.1 148.2 48.9Q148.2 43.9 146.8 40.1Q145.4 36.3 142.7 34.1Q140 31.9 136.1 31.9Q133.5 31.9 131.3 33Q129.1 34 127.5 35.8Q125.9 37.5 124.8 39.6Q123.7 41.7 123.2 44Q122.6 46.2 122.6 48.1V49.8Q122.6 52.3 123.4 55.1Q124.2 58 125.9 60.4Q127.6 62.8 130.1 64.3Q132.6 65.9 136 65.9ZM172.8 75V22.7H185.4V75ZM179.1 14.5Q175.3 14.5 173.2 12.9Q171.2 11.2 171.2 8.1Q171.2 5 173.2 3.4Q175.3 1.7 179.1 1.7Q183.1 1.7 185.1 3.3Q187.1 4.9 187.1 8.1Q187.1 11.2 185.1 12.9Q183 14.5 179.1 14.5ZM223.2 76.3Q216.9 76.3 212 74.5Q207 72.7 203.6 69.2Q200.2 65.8 198.4 60.9Q196.6 56 196.6 49.8Q196.6 43.6 198.4 38.4Q200.1 33.2 203.4 29.4Q206.7 25.6 211.5 23.5Q216.2 21.4 222.3 21.4Q228 21.4 232.5 23.3Q237 25.2 240.1 28.9Q243.2 32.7 244.7 38.2Q246.2 43.8 245.7 51.1L204.8 51.4V44.1L238.4 43.8L234 47.9Q234.6 42.2 233.1 38.5Q231.6 34.9 228.8 33.1Q226 31.4 222.4 31.4Q218.3 31.4 215.2 33.5Q212.1 35.7 210.5 39.8Q208.8 43.8 208.8 49.6Q208.8 58.3 212.7 62.6Q216.5 66.9 223.2 66.9Q226.2 66.9 228.3 66.2Q230.3 65.4 231.7 64.2Q233.1 62.9 234 61.3Q234.8 59.7 235.3 57.9L246.3 60.4Q245.5 64.1 243.7 67Q241.9 69.9 239.1 72Q236.2 74.1 232.3 75.2Q228.4 76.3 223.2 76.3Z";
const wordmarkChatPath = "M287.3 76.3Q279.8 76.3 273.9 74.2Q268 72 263.9 67.8Q259.8 63.5 257.6 57.2Q255.4 50.9 255.4 42.8Q255.4 34.4 257.7 27.9Q259.9 21.4 264 16.8Q268.1 12.3 273.8 10Q279.5 7.7 286.5 7.7Q291.9 7.7 296.5 9.1Q301.1 10.5 304.5 13.2Q307.8 16 309.7 19.8Q311.6 23.7 311.7 28.6L299.9 31.7Q300 27.2 298 24.2Q296 21.2 292.9 19.7Q289.7 18.2 286.1 18.2Q282.9 18.2 279.8 19.5Q276.6 20.8 274.1 23.6Q271.6 26.4 270.1 30.9Q268.6 35.5 268.6 42.1Q268.6 50.5 271.1 55.7Q273.5 60.9 277.9 63.3Q282.2 65.8 287.7 65.8Q293.3 65.8 296.6 63.5Q299.9 61.3 301.4 57.5Q302.9 53.8 303.1 49.4L314.2 51.3Q314.1 56.5 312.6 61.1Q311.1 65.7 308 69.1Q304.8 72.5 299.7 74.4Q294.6 76.3 287.3 76.3ZM324.7 75V42.5V4H337.4V20.3Q337.4 22.4 337.2 24.6Q337.1 26.8 336.8 29.1Q336.5 31.4 336.1 33.7Q335.8 36 335.4 38.3H337.5Q338.9 32.9 341.1 29.1Q343.3 25.4 346.8 23.4Q350.2 21.4 355.2 21.4Q364.3 21.4 368.8 27.7Q373.3 34.1 373.3 47V75H360.6V48.8Q360.6 40.2 358.1 36.1Q355.5 32 350.4 32Q346.2 32 343.4 34.5Q340.6 37.1 339.1 41.3Q337.6 45.5 337.3 50.8V75ZM398.7 76.3Q394.4 76.3 391 74.7Q387.6 73 385.6 69.7Q383.7 66.4 383.7 61.5Q383.7 57.4 385.2 54.5Q386.8 51.6 389.9 49.8Q393 47.9 397.6 46.6Q402.2 45.4 408.4 44.5Q411.8 44 414 43.5Q416.1 43 417.1 42Q418.1 40.9 418.1 38.8Q418.1 35.7 416 33.4Q413.8 31.2 409 31.2Q406.1 31.2 403.5 32.2Q400.8 33.2 398.9 35.3Q397 37.5 396.3 41L385 37.5Q386.1 33.5 388.2 30.5Q390.3 27.6 393.4 25.5Q396.5 23.4 400.5 22.4Q404.5 21.4 409.3 21.4Q416.6 21.4 421.3 23.7Q426 26.1 428.3 31Q430.6 36 430.6 43.8V53.6Q430.6 57 430.8 60.6Q430.9 64.3 431.1 67.9Q431.4 71.6 431.8 75H420.5Q420.1 72.2 419.8 69Q419.5 65.8 419.3 62.5H417.7Q416.3 66.3 413.7 69.4Q411.1 72.6 407.4 74.4Q403.6 76.3 398.7 76.3ZM403.7 67Q405.7 67 407.8 66.3Q409.8 65.6 411.8 64.2Q413.8 62.8 415.5 60.8Q417.2 58.7 418.4 55.9L418.2 47L420.6 47.4Q418.9 48.8 416.4 49.6Q413.9 50.4 411.1 50.8Q408.4 51.2 405.6 51.8Q402.9 52.3 400.7 53.1Q398.5 54 397.2 55.5Q395.9 57.1 395.9 59.8Q395.9 63.2 398.1 65.1Q400.3 67 403.7 67ZM462.5 76.2Q454.2 76.2 450.3 71.8Q446.4 67.3 446.4 57.9V32.8H438.7L438.9 22.8H444Q446.9 22.8 448.3 21.9Q449.7 21 450 18.7L451.2 11.1H458.5V22.7H472.3V33.2H458.5V57.4Q458.5 61.1 460.2 62.8Q462 64.5 465.5 64.5Q467.4 64.5 469.2 64Q471.1 63.6 472.7 62.5V74.5Q469.6 75.5 467.1 75.8Q464.5 76.2 462.5 76.2Z";
const wordmarkViewBox = "0 0 476 100";

// Dedicated share artwork. Same mark as the favicon, on the default dark ground, with the landing line.
export function nibieShareImage() {
  const name = getWordmark();
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: darkPalette.bgApp, color: darkPalette.logoBody, padding: "76px 84px" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <div style={{ display: "flex", width: 92, height: 92, alignItems: "center", justifyContent: "center", background: darkPalette.bgRaised, borderRadius: 24 }}>
          <svg width="56" height="56" viewBox={logoViewBox}>
            <path d={logoBodyPath} fill={logoBodyColor} fillRule="evenodd" />
            <path d={logoFoldPath} fill={logoFoldColor} fillRule="evenodd" />
          </svg>
        </div>
        {name === "Nibie Chat" ? (
          <svg style={{ marginLeft: 28 }} height="44" width={Math.round((476 * 44) / 100)} viewBox={wordmarkViewBox}>
            <path d={wordmarkNibiePath} fill={logoBodyColor} />
            <path d={wordmarkChatPath} fill={logoFoldColor} />
          </svg>
        ) : (
          <div style={{ display: "flex", marginLeft: 28, fontSize: 44, letterSpacing: "-0.04em" }}>{name}</div>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", width: 980 }}>
        <div style={{ display: "flex", width: 980, fontSize: 64, lineHeight: 1.08, letterSpacing: "-0.04em" }}>A quieter place to think with AI.</div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 28, color: darkPalette.textMuted }}>Personal AI workspace</div>
      </div>
    </div>,
    shareImageSize,
  );
}
