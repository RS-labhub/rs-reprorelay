import type { ReactNode } from "react";
import s from "./preview.module.css";

function WindowBar({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  return <g>
    <path className={s.rule} d={`M${x} ${y + 30}h${width}`} />
    <g className={s.windowDots}><circle cx={x + 14} cy={y + 15} r="2" /><circle cx={x + 23} cy={y + 15} r="2" /><circle cx={x + 32} cy={y + 15} r="2" /></g>
    <text className={s.windowTitle} x={x + 47} y={y + 19}>{children}</text>
  </g>;
}

function ReportStory() {
  return <svg className={s.drawing} viewBox="0 0 480 340" fill="none" aria-hidden="true">
    <path className={s.guide} d="M12 252H468M111 12V328M345 12V328" />
    <path className={s.connection} d="M192 105H222C260 105 252 65 292 65H309M384 65H407C428 65 438 75 438 96V139C438 156 423 156 405 156H304V176" />
    <path className={s.handoff} pathLength="1" d="M192 105H222C260 105 252 65 292 65H309" />
    <path className={s.replayPath} pathLength="1" d="M384 65H407C428 65 438 75 438 96V139C438 156 423 156 405 156H304V176" />
    <g className={s.reportSheet}>
      <rect className={s.paperUnderlay} x="37" y="36" width="158" height="190" rx="12" transform="rotate(-8 116 131)" />
      <g transform="rotate(-8 110 124)">
        <rect className={s.paper} x="27" y="25" width="166" height="194" rx="12" />
        <path className={s.rule} d="M27 65H193" />
        <path className={s.glyph} d="M44 40h10l5 5v11H44zM54 40v6h5" />
        <text className={s.label} x="68" y="51">Bug report</text>
        <text className={s.smallLabel} x="43" y="88">Steps + expected</text>
        <g className={s.writtenSteps}>
          <path className={s.stepTrack} d="M49 107v58" />
          <circle className={s.stepDot} cx="49" cy="107" r="3" /><circle className={s.stepDot} cx="49" cy="136" r="3" /><circle className={s.stepDot} cx="49" cy="165" r="3" />
          <path className={s.textLine} d="M64 104h94M64 112h65M64 133h80M64 141h94M64 162h94M64 170h52" />
        </g>
        <path className={s.rule} d="M43 187h134" />
        <text className={s.tinyLabel} x="43" y="204">Ready for review</text>
      </g>
    </g>
    <g>
      <circle className={s.avatarOuter} cx="345" cy="65" r="39" />
      <circle className={s.paper} cx="345" cy="65" r="31" />
      <circle className={s.glyph} cx="345" cy="57" r="8" />
      <path className={s.glyph} d="M330 80a15 15 0 0 1 30 0" />
      <g className={s.approvalSeal}>
        <circle className={s.seal} cx="375" cy="40" r="13" />
        <path className={s.sealCheck} pathLength="1" d="m369 40 4 4 8-9" />
      </g>
      <text className={s.label} x="345" y="124" textAnchor="middle">A teammate approves</text>
    </g>
    <g className={s.replayWindow}>
      <rect className={s.paperUnderlay} x="189" y="187" width="269" height="142" rx="12" />
      <rect className={s.paper} x="181" y="177" width="269" height="142" rx="12" />
      <WindowBar x={181} y={177} width={269}>Browser test</WindowBar>
      <g className={s.recordedFrames}>
        <rect className={s.thumbnail} x="197" y="220" width="111" height="58" rx="5" />
        <path className={s.rule} d="M197 232h111M210 244h30v23h-30z" />
        <path className={s.textLine} d="M250 245h44M250 253h31M250 264h38" />
        <rect className={s.thumbnail} x="322" y="220" width="111" height="58" rx="5" />
        <path className={s.rule} d="M322 232h111M335 244h30v23h-30z" />
        <path className={s.textLine} d="M375 245h44M375 253h31" />
        <rect className={s.outcomeDetail} x="374" y="259" width="45" height="12" rx="3" />
        <path className={s.glyph} d="M392 264h10" />
        <text className={s.tinyLabel} x="197" y="298">Expected result</text>
        <text className={s.tinyLabel} x="322" y="298">Recorded outcome</text>
      </g>
      <g className={s.reviewCursor} transform="translate(405 273)"><path className={s.cursor} d="m0 0 3 19 5-6 8-2z" /></g>
    </g>
    <circle className={s.relayDot} r="4" />
  </svg>;
}

function ReturnStory() {
  return <svg className={s.drawing} viewBox="0 0 480 340" fill="none" aria-hidden="true">
    <path className={s.guide} d="M15 288H465M240 14V326" />
    <g className={s.workspaceBack}>
      <rect className={s.paperUnderlay} x="88" y="43" width="306" height="239" rx="13" transform="rotate(6 241 162)" />
      <rect className={s.thumbnail} x="75" y="48" width="327" height="239" rx="13" transform="rotate(-3 238 167)" />
    </g>
    <g className={s.workspaceWindow}>
      <rect className={s.paper} x="61" y="60" width="352" height="231" rx="12" />
      <WindowBar x={61} y={60} width={352}>Your workspace</WindowBar>
      <path className={s.rule} d="M111 90v201" />
      <rect className={s.seal} x="74" y="104" width="24" height="24" rx="6" />
      <svg x="77" y="107" width="18" height="18" viewBox="0 0 48 48" className={s.workspaceMark}><use href="/reprorelay-mark.svg#relay-mark" /></svg>
      <path className={s.textLine} d="M78 147h16M78 163h12M78 179h16M78 267h16" />
      <rect className={s.selectedRow} x="124" y="106" width="274" height="48" rx="7" />
      <g>
        <path className={s.glyph} d="M139 121h9l5 5v14h-14zM148 121v6h5M143 132h6M143 136h4" />
        <text className={s.label} x="166" y="127">Continue a report</text>
        <path className={s.textLine} d="M166 139h106" />
        <path className={s.glyph} d="m139 177 7-3 7 3v6c0 4-7 8-7 8s-7-4-7-8zm3 5 3 3 5-6" />
        <text className={s.label} x="166" y="181">Review a plan</text>
        <path className={s.textLine} d="M166 193h126" />
        <path className={s.glyph} d="M139 230a8 8 0 1 1 1 9M139 223v7h7M147 226v6l4 2" />
        <text className={s.label} x="166" y="235">Inspect outcomes</text>
        <path className={s.textLine} d="M166 247h94" />
      </g>
      <path className={s.returnArrow} pathLength="1" d="M366 127h17m-5-5 5 5-5 5" />
    </g>
    <g className={s.savedReport}>
      <g transform="rotate(-12 51 177)">
        <rect className={s.paper} x="14" y="126" width="74" height="102" rx="9" />
        <path className={s.glyph} d="M31 143h11l6 6v17H31zM42 143v7h6" />
        <path className={s.textLine} d="M30 181h42M30 190h33M30 199h42M30 208h23" />
      </g>
    </g>
    <g className={s.savedEvidence}>
      <g transform="rotate(10 413 241)">
        <rect className={s.paper} x="371" y="195" width="86" height="96" rx="9" />
        <path className={s.rule} d="M381 209h66" />
        <rect className={s.thumbnail} x="381" y="218" width="66" height="39" rx="3" />
        <path className={s.textLine} d="M390 229h19M390 237h42M390 246h31M381 269h49M381 278h32" />
        <path className={s.glyph} d="M419 223v29" />
      </g>
    </g>
    <path className={s.returnTrail} pathLength="1" d="M29 98C-2 28 123 8 150 55" />
    <path className={s.returnTrailHead} d="m137 52 14 4 2-14" />
    <g className={s.resumeCursor}>
      <circle className={s.clickRipple} cx="293" cy="139" r="13" />
      <path className={s.cursor} d="m293 139 3 19 5-6 8-2z" />
    </g>
  </svg>;
}

export function AuthPreview({ mode }: { mode: "sign-in" | "sign-up" }) {
  const signup = mode === "sign-up";
  return <figure className={s.preview} aria-label={signup ? "Illustrated report, approval and recorded outcomes" : "Illustrated workspace return paths"}>
    {signup ? <ReportStory /> : <ReturnStory />}
  </figure>;
}
