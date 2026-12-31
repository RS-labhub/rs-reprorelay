"use client";

import { useEffect, useRef } from "react";

function Art({ x, y, lines, className = "" }: { x: number; y: number; lines: readonly string[]; className?: string }) {
  return <g transform={"translate(" + x + " " + y + ")"} className={className}><text xmlSpace="preserve">{lines.map((line, index) => <tspan key={index} x="0" y={index * 12}>{line}</tspan>)}</text></g>;
}

const monitor = [
  ".---------------------------.",
  "| o o                   _ x |",
  "|---------------------------|",
  "|                           |",
  "|                           |",
  "|                           |",
  "|                           |",
  "'-------------+-------------'",
  "          ____|____",
];

const ambientArt = [
  ["  .------------.", "  | + report   |", "  | : : : :    |", "  '-----.------'", "        '---o"],
  ["        .---o", "   o----+", "        '---+---o", "            '---o"],
  ["   .---------.", "   |\\       /|", "   | '.___.' |", "   '---------'", "          . . . o"],
  [" .----------------.", " | o o        _ x |", " |----------------|", " | [ ]  >  [:::]  |", " '----------------'"],
  [" o . . . . . . .", "               :", "     . . o . . '", "     :", "     ' . . . o"],
  ["      _|_", "   --( o )--", "      '|'    _|_", "          --( o )--", "             '|'"],
  [" .-----.", " | [x] |", " | : : |", " '---+-'", "     ' . . o"],
  ["  .---.    .---.", "  | > |....| : |", "  '---'    '---'", "     :       :", "     ' . o . '"],
];

export function JoinAsciiBackground() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let visible = true;
    const update = () => { element.dataset.playing = String(visible && !document.hidden); };
    const observer = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; update(); });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    update();
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", update); };
  }, []);

  return <div ref={root} className="join-background" aria-hidden="true">
    <div className="join-ascii-ambient">{ambientArt.map((lines, index) => <pre key={index} className="join-ascii-detail">{lines.join("\n")}</pre>)}</div>
    <div className="join-ascii" aria-hidden="true">
    <svg className="join-ascii-film" viewBox="0 0 1600 360" fill="currentColor" focusable="false">
      <g className="join-film-world">
        <g className="join-film-factories">
          <Art x={0} y={148} className="join-film-factory join-film-workshop" lines={[
            "                   /|           /|           /|",
            "                  / |          / |          / |",
            "    _____________/  |_________/  |_________/  |________",
            "   |   .---.     .---.      .---.      .---.           |",
            "   |   | + |     | + |      | + |      | + |           |",
            "   |   '---'     '---'      '---'      '---'           |",
            "   |                                                  |",
            "   |   .----------.          .-------------------.    |",
            "   |   |  INTAKE  |          |   []   []   []    |    |",
            "   |   |__________|          |___________________|    |",
            "   |        ||                        ||              |",
            "   |________||________________________||______________|",
            "     |  |    .-------------------.              |  |",
            " ____|__|____|_o___o___o___o___o_|______________|__|___",
            "    :    :        :        :           :        :",
          ]} />
          <Art x={420} y={74} className="join-film-factory join-film-tower" lines={[
            "              .-------.",
            "              |  ___  |",
            "              | |___| |",
            "           ___|_______|___",
            "          /_______________\\",
            "          |  []  []  []  |",
            "          |             |__________________",
            "          |  []  []  []  |    .---.   .---.  |",
            "          |             |    | + |   | + |  |",
            "          |  []  []  []  |    '---'   '---'  |",
            "          |             |                   |",
            "          |-------------|     REVIEW        |",
            "          |  .-------.  |                   |",
            "          |  |       |  |   .------------.  |",
            "          |  |       |  |   |   __  __   |  |",
            "          |  |_______|  |   |__|__||__|__|  |",
            "          |_____________|___________________|",
            "            |  |   |  |         |  |   |  |",
            "       _____|__|___|__|_________|__|___|__|_____",
            "            :      :                :",
            "    . . . . ' . . . ' . . . . . . . ' . . . .",
          ]} />
          <Art x={815} y={124} className="join-film-factory join-film-replay-hall" lines={[
            "                    ____",
            "               ____/____\\____",
            "              /              \\",
            "     ________/________________\\__________",
            "    |   .----.   .----.   .----.          |",
            "    |   | +  |   | +  |   | +  |          |",
            "    |   '----'   '----'   '----'          |",
            "    |                                     |",
            "    |      .----------------------.       |",
            "    |      |   REPLAY / EVIDENCE   |       |",
            "    |      |                      |       |",
            "    |      |   >    []    []      |       |",
            "    |      '----------------------'       |",
            "    |_____________________________________|",
            "       ||                              ||",
            " ______||______________________________||______",
            "       :              :                :",
          ]} />
          <Art x={1215} y={48} className="join-film-factory join-film-stacks" lines={[
            "          ___",
            "         |===|                  ___",
            "         |   |                 |===|",
            "         |   |        ___      |   |",
            "         |===|       |===|     |   |",
            "         |   |       |   |     |===|",
            "         |   |       |   |     |   |",
            "         |===|       |===|     |   |",
            "       __|___|_______|___|_____|___|___",
            "      /______________________________/|",
            "     |  []  []  []  []  []  []  []  | |",
            "     |                              | |",
            "     |      .---------------.       | |",
            "     |      |  .--.  .--.   |       | |",
            "     |      |  |  |  |  |   |       | |",
            "     |      |  '--'  '--'   |       | |",
            "     |      '---------------'       | |",
            "     |                              | |",
            "     |   .----.          .----.     | |",
            "     |   |    |          |    |     | /",
            "     |___|____|__________|____|_____|/",
            "       | |                      | |",
            "  _____|_|______________________|_|_____",
            "        :       :       :       :",
          ]} />
          <Art x={1435} y={172} className="join-film-annex" lines={[
            "      .----.",
            "  ____| [] |______________",
            " |    |____|             /|",
            " |  .---.  .---.  .---. | |",
            " |  | + |  | + |  | + | | |",
            " |  '---'  '---'  '---' | |",
            " |                      | |",
            " |   .------------.     | |",
            " |   |  []   []   |     | |",
            " |___|____________|_____|/",
            "   ||       ||       ||",
            " __||_______||_______||___",
            "   :        :        :",
          ]} />
          <Art x={2} y={346} lines={["=".repeat(296)]} />
        </g>
        <g className="join-film-story" transform="translate(250 120)">
        <g className="join-film-scenery">
          <Art x={20} y={22} lines={[
            "                      .--.                             .---.                                  .--.",
            "                 .---(    ).                       .--(     )--.                         .---(    ).",
            "                 '--------- '                      '-----------'                         '--------- '",
          ]} className="join-film-clouds" />
          <Art x={10} y={58} lines={[
            "    .----.   __       .-------.       __   .----.       .--------.         __       .----.        .----.",
            "____| [] |__|  |______| [] [] |______|  |__| [] |_______| []  [] |________|  |______| [] |________| [] |____",
            "    | [] |  |__|      | [] [] |      |__|  | [] |       | []  [] |        |__|      | [] |        | [] |",
          ]} />
          <Art x={7} y={218} lines={[
            "__________________________________________________________________________________________________________________________________________________________________________________",
            "      /                         /                             /                             /                             /                           /",
          ]} />
          <Art x={337} y={145} lines={["   _\\|/_", "  ( \\|/ )", "   \\ | /", "    \\|/", "   [___]", "    |_|"]} className="join-film-plant" />
          <Art x={1055} y={134} lines={["   \\ | /", "  --\\|/--", "  ( /|\\ )", "   / | \\", "     |", "   [___]", "   |___|"]} className="join-film-plant" />
          <Art x={12} y={117} lines={[" .---.", " |___|", "   |", " __|__"]} />
        </g>

        <g className="join-film-actor join-film-developer">
          <Art x={58} y={98} lines={["   .----.", "  / .--. \\", "  | o  o |", "   \\ -- /", "   _|__|_", "  / |  | \\", " |  |__|  |", " |__/  \\__|", "   | /| |", "  _|/ |_|_"]} />
          <g className="join-film-typing"><Art x={115} y={158} lines={["__o", "   '---."]} className="join-film-warm" /></g>
        </g>
        <rect className="join-film-screen-backing" x="147" y="89" width="160" height="111" />
        <Art x={149} y={91} lines={monitor} />
        <g className="join-film-report">
          <Art x={161} y={127} lines={["REPORT / navigation", "[=] Menu", " ! panel stays closed"]} className="join-film-warm" />
          <g className="join-film-cursor"><Art x={198} y={146} lines={["^"]} /></g>
        </g>
        <Art x={130} y={202} lines={[".----------------------------------.", "|__________________________________|", "  | |                          | |"]} />
        <Art x={286} y={178} lines={[" ( (", " .--.", " |__|)"]} className="join-film-coffee" />

        <g className="join-film-actor join-film-reviewer">
          <Art x={434} y={98} lines={["   .----.", "  /~~~~~~\\", "  | o  o |", "   \\ __ /", "   _|__|_", "  / |  | \\", " |  |__|  |", " |__/  \\__|", "   | |\\ |", "  _|_| \\|_"]} />
          <g className="join-film-reach"><Art x={415} y={158} lines={["o___", "    '---"]} className="join-film-warm" /></g>
        </g>
        <rect className="join-film-screen-backing" x="521" y="89" width="160" height="111" />
        <Art x={523} y={91} lines={monitor} />
        <g className="join-film-plan"><Art x={535} y={127} lines={["REVIEW / the plan", " > open navigation", " > check the panel"]} /></g>
        <g className="join-film-approved"><Art x={535} y={127} lines={["REVIEW / the plan", " [x] teammate approved", "     ready to replay"]} className="join-film-cool" /></g>
        <Art x={504} y={202} lines={[".----------------------------------.", "|__________________________________|", "  | |                          | |"]} />
        <Art x={708} y={182} lines={[" .--.", " |__|", " [__]"]} />

        <rect className="join-film-screen-backing" x="815" y="89" width="160" height="111" />
        <Art x={817} y={91} lines={monitor} />
        <g className="join-film-waiting"><Art x={829} y={127} lines={["REPLAY / navigation", " [ ] waiting for review", " ..."]} /></g>
        <g className="join-film-replay"><Art x={829} y={127} lines={["REPLAY / navigation", " [=]  >  [ panel ]", " [====>          ]"]} className="join-film-cool" /></g>
        <g className="join-film-evidence"><Art x={829} y={127} lines={["EVIDENCE / recorded", " | : | : | : | : |", " ! mismatch captured"]} className="join-film-cool" /></g>
        <Art x={799} y={202} lines={[".----------------------------------.", "|__________________________________|", "  | |                          | |"]} />
        <g className="join-film-scan"><Art x={837} y={150} lines={["....................."]} className="join-film-cool" /></g>

        <g className="join-film-delivery">
          <g className="join-film-walk">
            <Art x={306} y={160} lines={[" .---.", " |o o|", " /|_|\\", "  / \\"]} className="join-film-warm" />
            <Art x={326} y={158} lines={[".___.", "|\\ /|", "'---'"]} className="join-film-warm" />
          </g>
        </g>
        <g className="join-film-run">
          <Art x={736} y={175} lines={[".______.", "| >_   |", "'-o--o-'"]} className="join-film-cool" />
        </g>
        <g className="join-film-team-review">
          <Art x={1008} y={133} lines={[" .---.", " |o o|", "  \\_/", " _/|\\_o", "   |", "  / \\", " _| |_"]} className="join-film-cool" />
        </g>
        </g>
      </g>
    </svg>
    </div>
  </div>;
}
