import { quality } from "../core/Quality";

// A "Graphics: Auto (High)" button in the main menu and the pause menu. Each press picks the next setting:
// Auto -> Low -> Medium -> High -> Auto (see core/Quality.ts). The menus themselves are built by Menus.ts; this
// button is added to them once they exist, next to the sound button, and styled like the other secondary buttons.
export function installGraphicsMenu(): void {
  const buttons: HTMLButtonElement[] = [];
  const refresh = () => {
    for (const button of buttons) button.textContent = `Graphics: ${quality.label}`;
  };
  for (const sound of document.querySelectorAll<HTMLButtonElement>('.menu [data-action="sound"]')) {
    const menu = sound.closest(".menu");
    if (!menu || !(menu.classList.contains("main") || menu.querySelector('[data-action="resume"]'))) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary gfx-toggle";
    button.title = "Auto picks the quality for this device and lowers it if the game gets slow";
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      button.blur();
      quality.cycle();
      refresh();
    });
    sound.after(button);
    buttons.push(button);
  }
  quality.onChange.add(refresh);
  refresh();
}
