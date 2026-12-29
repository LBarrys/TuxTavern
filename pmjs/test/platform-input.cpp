#include "platform/platform.hpp"

#include <SDL.h>
#include <dlfcn.h>

#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>

int main(int argc, char** argv) {
  const bool exitBack = argc > 1 && std::strcmp(argv[1], "--exit-back") == 0;
  const bool noExitHotkey = argc > 1 && std::strcmp(argv[1], "--no-exit-hotkey") == 0;
  if (noExitHotkey) unsetenv("PMJS_EXIT_HOTKEY");
  else SDL_setenv("PMJS_EXIT_HOTKEY", exitBack ? "back" : "leftstick", 1);
  const std::pair<int, int> buttonMappings[] = {
    {SDL_CONTROLLER_BUTTON_A, 0}, {SDL_CONTROLLER_BUTTON_B, 1},
    {SDL_CONTROLLER_BUTTON_X, 2}, {SDL_CONTROLLER_BUTTON_Y, 3},
    {SDL_CONTROLLER_BUTTON_LEFTSHOULDER, 4}, {SDL_CONTROLLER_BUTTON_RIGHTSHOULDER, 5},
    {SDL_CONTROLLER_BUTTON_BACK, 8}, {SDL_CONTROLLER_BUTTON_START, 9},
    {SDL_CONTROLLER_BUTTON_LEFTSTICK, 10}, {SDL_CONTROLLER_BUTTON_RIGHTSTICK, 11},
    {SDL_CONTROLLER_BUTTON_DPAD_UP, 12}, {SDL_CONTROLLER_BUTTON_DPAD_DOWN, 13},
    {SDL_CONTROLLER_BUTTON_DPAD_LEFT, 14}, {SDL_CONTROLLER_BUTTON_DPAD_RIGHT, 15},
    {SDL_CONTROLLER_BUTTON_GUIDE, 16}
  };
  for (const auto& [sdlButton, browserButton] : buttonMappings) {
    if (pmjs::standardGamepadButton(sdlButton) != browserButton) {
      std::cerr << "incorrect standard gamepad button mapping: " << sdlButton << '\n';
      return 1;
    }
  }
  pmjs::Platform platform(64, 64, "pmjs input test");
  // As an NW.js window: the user can resize it, and a scaled display gets full-resolution pixels.
  const auto flags = SDL_GetWindowFlags(SDL_GetWindowFromID(platform.windowId()));
  if (!(flags & SDL_WINDOW_RESIZABLE) || !(flags & SDL_WINDOW_ALLOW_HIGHDPI)) {
    std::cerr << "window is not resizable and high-DPI aware\n";
    return 1;
  }
  if (platform.fullscreen()) return 1;
  platform.setFullscreen(true);
  // SDL3 (under sdl2-compat, as on BusyLinux) waits for the window manager to confirm fullscreen;
  // Xvfb has none, so on X11 an unconfirmed request is skipped. SDL2 on X11 and Wayland confirm.
  const bool unconfirmed = !platform.fullscreen() && std::strcmp(SDL_GetCurrentVideoDriver(), "x11") == 0;
  if (unconfirmed) std::cerr << "fullscreen not confirmed (X11 without a window manager); not checked\n";
  else if (!platform.fullscreen()) return 1;
  platform.setFullscreen(false);
  if (platform.fullscreen()) return 1;
  SDL_Window* window = SDL_GetWindowFromID(platform.windowId());
  SDL_SetWindowSize(window, 80, 48);
  if (!platform.pollEvents()) return 1;
  int actualWidth = 0, actualHeight = 0;
  SDL_GetWindowSize(window, &actualWidth, &actualHeight);
  if (platform.windowWidth() != actualWidth || platform.windowHeight() != actualHeight ||
      actualWidth != 80 || actualHeight != 48) {
    std::cerr << "platform window dimensions did not follow SDL resize\n";
    return 1;
  }
  SDL_Event event{};
  event.type = SDL_WINDOWEVENT;
  event.window.windowID = platform.windowId();
  event.window.event = SDL_WINDOWEVENT_FOCUS_GAINED;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  platform.clearPointerEvents();
  platform.clearKeyEvents();
  // sdl2-compat (SDL3 underneath, as on BusyLinux) crashes in SDL_PushEvent on a text event; SDL
  // itself still delivers typed text, so only this pushed one is left out there.
  if (dlopen("libSDL3.so.0", RTLD_NOW | RTLD_NOLOAD)) {
    std::cerr << "sdl2-compat: pushed text input not checked\n";
  } else {
    platform.setTextInput(true);
    event = {}; event.type = SDL_TEXTINPUT; event.text.windowID = platform.windowId();
    std::strcpy(event.text.text, "A猫");
    if (SDL_PushEvent(&event) != 1 || !platform.pollEvents() ||
        platform.keyEvents().size() != 1 || platform.keyEvents()[0].text != "A猫") return 1;
    platform.clearKeyEvents();
    platform.setTextInput(false);
    if (SDL_PushEvent(&event) != 1 || !platform.pollEvents() || !platform.keyEvents().empty()) return 1;
  }
  for (Uint32 type : {SDL_MOUSEBUTTONDOWN, SDL_MOUSEBUTTONUP}) {
    event = {}; event.type = type; event.button.windowID = platform.windowId();
    event.button.button = SDL_BUTTON_LEFT; event.button.x = 17; event.button.y = 23;
    if (SDL_PushEvent(&event) != 1) return 1;
  }
  event = {}; event.type = SDL_MOUSEWHEEL; event.wheel.windowID = platform.windowId();
  event.wheel.x = 1; event.wheel.y = -2;
#if SDL_VERSION_ATLEAST(2, 0, 18)
  event.wheel.preciseX = 1; event.wheel.preciseY = -2;
#endif
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  const auto& pointer = platform.pointerEvents();
  if (pointer.size() != 3 || pointer[0].type != "mousedown" || pointer[1].type != "mouseup" ||
      pointer[0].x != 17 || pointer[0].y != 23 || pointer[0].buttons != 1 || pointer[1].buttons != 0 ||
      pointer[2].deltaX != 100 || pointer[2].deltaY != 200) return 1;
  platform.clearPointerEvents();
  event = {}; event.type = SDL_MOUSEBUTTONDOWN; event.button.windowID = platform.windowId();
  event.button.button = SDL_BUTTON_RIGHT;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  platform.clearPointerEvents();
  event = {}; event.type = SDL_WINDOWEVENT; event.window.windowID = platform.windowId();
  event.window.event = SDL_WINDOWEVENT_FOCUS_LOST;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (platform.pointerEvents().size() != 1 || platform.pointerEvents()[0].button != 2 ||
      !platform.pointerEvents()[0].cancelled || platform.pointerEvents()[0].buttons != 0) return 1;
  platform.clearPointerEvents();
  event.window.event = SDL_WINDOWEVENT_FOCUS_GAINED;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  event = {};
  event.type = SDL_KEYDOWN;
  event.key.keysym.sym = SDLK_RETURN;
  event.key.repeat = 0;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;

  constexpr std::uint32_t ok = 1U << 4U;
  const std::uint32_t state = platform.inputState();
  if ((state & ok) == 0 || (state & (ok << 16U)) == 0) {
    std::cerr << "input state lost down or pressed bits: " << state << '\n';
    return 1;
  }
  if (platform.keysDown() != std::vector<int>{13} ||
      platform.keysPressed() != std::vector<int>{13} ||
      platform.keyEvents().size() != 1) return 1;
  platform.finishLogicStep();
  if (!platform.keysPressed().empty()) return 1;
  if (platform.inputState() != ok) {
    std::cerr << "pressed bits survived the logic step\n";
    return 1;
  }
  event = {};
  event.type = SDL_CONTROLLERDEVICEREMOVED;
  event.cdevice.which = -1;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (!platform.inputDown("ok")) {
    std::cerr << "controller removal cleared held keyboard action\n";
    return 1;
  }
  event = {};
  event.type = SDL_KEYDOWN;
  event.key.keysym.sym = SDLK_x;
  event.key.repeat = 0;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  constexpr std::uint32_t escapePressed = (1U << 5U) << 16U;
  if ((platform.inputState() & escapePressed) == 0) {
    std::cerr << "pressed edge was not latched\n";
    return 1;
  }
  event = {};
  event.type = SDL_KEYDOWN;
  event.key.keysym.sym = SDLK_a;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (platform.keysPressed().empty() || platform.keysPressed().back() != 65) return 1;
  event.key.keysym.sym = SDLK_EQUALS;
  event.key.keysym.scancode = SDL_SCANCODE_EQUALS;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (platform.keyEvents().back().code != "Equal") {
    std::cerr << "= key has code " << platform.keyEvents().back().code << ", not Equal\n";
    return 1;
  }
  event = {};
  event.type = SDL_KEYDOWN;
  event.key.keysym.sym = SDLK_a;
  for (const auto modifiers : {KMOD_NONE, KMOD_LSHIFT, KMOD_CAPS, static_cast<SDL_Keymod>(KMOD_LSHIFT | KMOD_CAPS)}) {
    event.key.keysym.mod = modifiers;
    const bool uppercase = modifiers == KMOD_LSHIFT || modifiers == KMOD_CAPS;
    if (SDL_PushEvent(&event) != 1 || !platform.pollEvents() ||
        platform.keyEvents().back().key != (uppercase ? "A" : "a") ||
        platform.keyEvents().back().keyCode != 65) return 1;
  }
  const struct { SDL_Keycode sym; int keyCode; const char* code; const char* key; Uint16 mod = 0; } bindings[] = {
    {SDLK_1, 49, "Digit1", "!", KMOD_LSHIFT},
    {SDLK_0, 48, "Digit0", ")", KMOD_RSHIFT | KMOD_CAPS},
    {SDLK_SLASH, 191, "Slash", "?", KMOD_RSHIFT},
    {SDLK_SLASH, 191, "Slash", "/", KMOD_CAPS},
    {SDLK_KP_0, 45, "Numpad0", "Insert"},
    {SDLK_KP_1, 35, "Numpad1", "End"},
    {SDLK_KP_2, 40, "Numpad2", "ArrowDown"},
    {SDLK_KP_3, 34, "Numpad3", "PageDown"},
    {SDLK_KP_4, 37, "Numpad4", "ArrowLeft"},
    {SDLK_KP_5, 12, "Numpad5", "Clear"},
    {SDLK_KP_6, 39, "Numpad6", "ArrowRight"},
    {SDLK_KP_7, 36, "Numpad7", "Home"},
    {SDLK_KP_8, 38, "Numpad8", "ArrowUp"},
    {SDLK_KP_9, 33, "Numpad9", "PageUp"},
    {SDLK_KP_PERIOD, 46, "NumpadDecimal", "Delete"},
    {SDLK_KP_PERIOD, 110, "NumpadDecimal", ".", KMOD_NUM},
    {SDLK_KP_COMMA, 110, "NumpadComma", "."},
    {SDLK_KP_1, 97, "Numpad1", "1", KMOD_NUM},
    {SDLK_KP_1, 35, "Numpad1", "End", KMOD_NUM | KMOD_LSHIFT},
    {SDLK_KP_MULTIPLY, 106, "NumpadMultiply", "*"},
    {SDLK_KP_PLUS, 107, "NumpadAdd", "+"},
    {SDLK_KP_MINUS, 109, "NumpadSubtract", "-"},
    {SDLK_KP_DIVIDE, 111, "NumpadDivide", "/"},
    {SDLK_PAUSE, 19, "Pause", "Pause"},
    {SDLK_CAPSLOCK, 20, "CapsLock", "CapsLock"},
    {SDLK_NUMLOCKCLEAR, 144, "NumLock", "NumLock"},
    {SDLK_SCROLLLOCK, 145, "ScrollLock", "ScrollLock"},
  };
  for (const auto& binding : bindings) {
    for (const auto type : {SDL_KEYDOWN, SDL_KEYUP}) {
      event = {};
      event.type = type;
      event.key.keysym.sym = binding.sym;
      event.key.keysym.mod = binding.mod;
      if (type == SDL_KEYUP && binding.sym == SDLK_KP_3) event.key.keysym.mod = KMOD_NUM;
      event.key.keysym.scancode = SDL_GetScancodeFromKey(binding.sym);
      platform.clearKeyEvents();
      if (SDL_PushEvent(&event) != 1 || !platform.pollEvents() || platform.keyEvents().size() != 1) return 1;
      const auto& key = platform.keyEvents().front();
      if (key.keyCode != binding.keyCode || key.code != binding.code || key.key != binding.key ||
          key.down != (type == SDL_KEYDOWN)) {
        std::cerr << binding.code << " expected " << binding.key << ", got " << key.key << " (" << key.keyCode << ")\n";
        return 1;
      }
    }
  }
  platform.consumePressed();
  if ((platform.inputState() & escapePressed) != 0) {
    std::cerr << "consumePressed did not clear the pressed edge\n";
    return 1;
  }
  event = {};
  event.type = SDL_WINDOWEVENT;
  event.window.windowID = platform.windowId();
  event.window.event = SDL_WINDOWEVENT_FOCUS_LOST;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (!platform.keysDown().empty() || !platform.keysPressed().empty() ||
      platform.inputState() != 0) {
    std::cerr << "focus loss retained physical input\n";
    return 1;
  }
  event = {};
  event.type = SDL_WINDOWEVENT;
  event.window.windowID = platform.windowId();
  event.window.event = SDL_WINDOWEVENT_FOCUS_GAINED;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  event = {};
  event.type = SDL_KEYDOWN;
  event.key.keysym.sym = SDLK_RETURN;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;

  const int firstIndex = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
    SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
  const int secondIndex = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
    SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
  if (firstIndex < 0 || secondIndex < 0 || !platform.pollEvents()) return 1;
  SDL_Joystick* first = SDL_JoystickOpen(firstIndex);
  SDL_Joystick* second = SDL_JoystickOpen(secondIndex);
  if (!first || !second) return 1;
  SDL_JoystickSetVirtualButton(first, SDL_CONTROLLER_BUTTON_X, 1);
  SDL_JoystickSetVirtualButton(second, SDL_CONTROLLER_BUTTON_Y, 1);
  if (!platform.pollEvents()) return 1;
  if (!platform.inputDown("shift") || !platform.inputDown("escape")) {
    std::cerr << "virtual controller actions were not held\n";
    return 1;
  }
  SDL_JoystickDetachVirtual(firstIndex);
  if (!platform.pollEvents()) return 1;
  if (!platform.inputDown("ok") || !platform.inputDown("escape") ||
      platform.inputDown("shift")) {
    std::cerr << "controller removal did not preserve remaining actions\n";
    return 1;
  }
  // Upstream 37b51a4, 4fa9351: the id carries vendor and product as Chromium's does, whatever the name's length.
  SDL_VirtualJoystickDesc described{};
  described.version = SDL_VIRTUAL_JOYSTICK_DESC_VERSION;
  described.type = SDL_JOYSTICK_TYPE_GAMECONTROLLER;
  described.naxes = SDL_CONTROLLER_AXIS_MAX;
  described.nbuttons = SDL_CONTROLLER_BUTTON_MAX;
  described.vendor_id = 0x054c;
  described.product_id = 0x0ce6;
  const std::string longName(300, 'p');
  described.name = longName.c_str();
  const int describedIndex = SDL_JoystickAttachVirtualEx(&described);
  if (describedIndex < 0 || !platform.pollEvents()) return 1;
  SDL_Joystick* describedPad = SDL_JoystickOpen(describedIndex);
  if (!describedPad || !platform.pollEvents()) return 1;
  const std::string suffix = " (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";
  bool identified = false;
  for (const auto& pad : platform.gamepads()) {
    identified = identified || (pad.id.size() > suffix.size() &&
      pad.id.compare(pad.id.size() - suffix.size(), suffix.size(), suffix) == 0 &&
      pad.id.find(longName.substr(0, 64)) == 0);
  }
  if (!identified) {
    std::cerr << "gamepad id lacks its vendor and product\n";
    return 1;
  }
  SDL_JoystickClose(describedPad);
  SDL_JoystickDetachVirtual(describedIndex);
  if (!platform.pollEvents()) return 1;

  const int thirdIndex = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
    SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
  if (thirdIndex < 0 || !platform.pollEvents()) return 1;
  SDL_Joystick* third = SDL_JoystickOpen(thirdIndex);
  if (!third) return 1;
  const int firstInstance = SDL_JoystickInstanceID(third);
  const int secondInstance = SDL_JoystickInstanceID(second);
  const auto buttonEvent = [&](int instance, int button, bool down) {
    SDL_Event buttonInput{};
    buttonInput.type = down ? SDL_CONTROLLERBUTTONDOWN : SDL_CONTROLLERBUTTONUP;
    buttonInput.cbutton.which = instance;
    buttonInput.cbutton.button = button;
    return SDL_PushEvent(&buttonInput) == 1 && platform.pollEvents();
  };
  if (noExitHotkey) {
    if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_START, true) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_BACK, true) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_GUIDE, true)) {
      std::cerr << "unconfigured exit chord quit the game\n";
      return 1;
    }
    SDL_JoystickClose(third);
    SDL_JoystickClose(first);
    SDL_JoystickClose(second);
    return 0;
  }
  if (exitBack) {
    if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_GUIDE, true) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_A, true) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_A, false) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_GUIDE, false) ||
        !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_START, true) ||
        !buttonEvent(secondInstance, SDL_CONTROLLER_BUTTON_BACK, true)) return 1;
    if (buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_BACK, true)) {
      std::cerr << "Start + Back did not request exit\n";
      return 1;
    }
    SDL_JoystickClose(third);
    SDL_JoystickClose(first);
    SDL_JoystickClose(second);
    return 0;
  }
  if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_START, true)) return 1;
  event = {};
  event.type = SDL_WINDOWEVENT;
  event.window.windowID = platform.windowId();
  event.window.event = SDL_WINDOWEVENT_FOCUS_LOST;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  event.window.event = SDL_WINDOWEVENT_FOCUS_GAINED;
  if (SDL_PushEvent(&event) != 1 || !platform.pollEvents()) return 1;
  if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, true)) {
    std::cerr << "focus loss retained an exit chord\n";
    return 1;
  }
  if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, false) ||
      !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_BACK, true) ||
      !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_START, true)) {
    std::cerr << "firmware hotkey override was ignored\n";
    return 1;
  }
  if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_BACK, false) ||
      !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_START, false) ||
      !buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, true) ||
      !buttonEvent(secondInstance, SDL_CONTROLLER_BUTTON_START, true)) {
    std::cerr << "exit chord combined different controllers\n";
    return 1;
  }
  if (!buttonEvent(firstInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, false)) return 1;
  if (buttonEvent(secondInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, true)) {
    std::cerr << "configured exit chord did not quit\n";
    return 1;
  }
  if (!buttonEvent(secondInstance, SDL_CONTROLLER_BUTTON_LEFTSTICK, false)) return 1;
  platform.takeWindowEvents();
  SDL_Event close{};
  close.type = SDL_QUIT;
  platform.interceptWindowClose(true);
  if (SDL_PushEvent(&close) != 1 || !platform.pollEvents()) {
    std::cerr << "window close bypassed guest interception\n";
    return 1;
  }
  const auto closeEvents = platform.takeWindowEvents();
  int closes = 0;
  for (const auto& value : closeEvents) if (value.type == "close") ++closes;
  if (closes != 1 || !platform.takeWindowEvents().empty()) {
    std::cerr << "window close count=" << closes << " events=" << closeEvents.size() << "\n";
    return 1;
  }
  platform.interceptWindowClose(false);
  if (SDL_PushEvent(&close) != 1 || platform.pollEvents()) {
    std::cerr << "pre-session window close was ignored\n";
    return 1;
  }
  SDL_JoystickClose(third);
  SDL_JoystickClose(first);
  SDL_JoystickClose(second);
  return 0;
}
