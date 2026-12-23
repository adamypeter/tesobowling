// Itt lehet személyre szabni. Mentés után töltsd fel újra a fájlt.
window.CONFIG = {
  players: ["Csongor", "Napó"],

  // Laura videója (pl. "assets/laura.mp4"). Üresen feliratos "hívás" megy.
  video: "",
  callLines: [
    "Sziasztok! Halljátok?",
    "Van nektek valamim karácsonyra…",
    "…de meg kell dolgoznotok érte.",
    "Tegyétek le a két telefont az asztalra.",
    "A tetejük érjen össze, ti meg üljetek szembe.",
    "Az egyikőtök gurít, a másiknál dőlnek a bábuk. Hajrá!"
  ],

  // A meghívó
  date: "December 29.",
  time: "",    // pl. "18:00"
  place: "",   // pl. a bowlingpálya neve
  joke: "A cipőt a pályán adják, a zoknit Laura.",

  // A két telefon közös "szobája"
  room: "tesobowl-h7k2v9qm",
  brokers: ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"]
};
