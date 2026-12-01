(() => {
  const dialog = document.getElementById("confirm-dialog");
  const voiceToggle = document.getElementById("voice-toggle");
  const voiceToggleLabel = document.getElementById("voice-toggle-label");
  const quickChoiceToggle = document.getElementById("quick-choice-toggle");
  const quickChoiceToggleLabel = document.getElementById("quick-choice-toggle-label");
  const sidebarToggle = document.getElementById("sidebar-toggle");
  const appShell = document.querySelector(".app-shell");
  const speechAvailable = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  let finishConfirmation = null;

  function updateSidebarControl() {
    if (!sidebarToggle || !appShell) return;
    const expanded = !appShell.classList.contains("sidebar-collapsed");
    sidebarToggle.setAttribute("aria-expanded", String(expanded));
    sidebarToggle.setAttribute("aria-label", `${expanded ? "Collapse" : "Expand"} chat sidebar`);
    sidebarToggle.title = `${expanded ? "Collapse" : "Expand"} sidebar`;
  }

  if (sidebarToggle && appShell) {
    const savedState = window.localStorage.getItem("beans-sidebar-collapsed");
    const startCollapsed = savedState === null
      ? window.matchMedia("(max-width: 700px)").matches
      : savedState === "true";
    appShell.classList.toggle("sidebar-collapsed", startCollapsed);
    updateSidebarControl();
    sidebarToggle.addEventListener("click", () => {
      const collapsed = appShell.classList.toggle("sidebar-collapsed");
      window.localStorage.setItem("beans-sidebar-collapsed", String(collapsed));
      updateSidebarControl();
    });
  }

  function cookie(name) {
    return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";
  }

  function updateVoiceControl() {
    if (!voiceToggle || !voiceToggleLabel) return;
    if (!speechAvailable) {
      voiceToggle.disabled = true;
      voiceToggle.setAttribute("aria-pressed", "false");
      voiceToggle.setAttribute("aria-label", "Bean's spoken voice is unavailable in this browser");
      voiceToggleLabel.textContent = "Voice unavailable";
      return;
    }
    const enabled = window.localStorage.getItem("beans-voice-enabled") !== "false";
    voiceToggle.setAttribute("aria-pressed", String(enabled));
    voiceToggle.setAttribute("aria-label", `Turn Bean's spoken voice ${enabled ? "off" : "on"}`);
    voiceToggleLabel.textContent = `Bean voice: ${enabled ? "On" : "Off"}`;
  }

  if (voiceToggle) {
    updateVoiceControl();
    voiceToggle.addEventListener("click", () => {
      if (!speechAvailable) return;
      const enabled = window.localStorage.getItem("beans-voice-enabled") === "false";
      window.localStorage.setItem("beans-voice-enabled", String(enabled));
      updateVoiceControl();
      if (!enabled) {
        window.speechSynthesis.cancel();
        document.getElementById("bean-stage")?.classList.remove("speaking");
        const status = document.getElementById("bean-status");
        if (status) status.textContent = "Ready when you are";
      }
    });
  }

  function updateQuickChoiceControl() {
    const enabled = window.localStorage.getItem("beans-quick-choices-enabled") !== "false";
    document.documentElement.classList.toggle("quick-choices-disabled", !enabled);
    if (!quickChoiceToggle || !quickChoiceToggleLabel) return;
    quickChoiceToggle.setAttribute("aria-pressed", String(enabled));
    quickChoiceToggle.setAttribute("aria-label", `Turn quick choices ${enabled ? "off" : "on"}`);
    quickChoiceToggleLabel.textContent = `Quick choices: ${enabled ? "On" : "Off"}`;
  }

  if (quickChoiceToggle) {
    updateQuickChoiceControl();
    quickChoiceToggle.addEventListener("click", () => {
      const enabled = window.localStorage.getItem("beans-quick-choices-enabled") === "false";
      window.localStorage.setItem("beans-quick-choices-enabled", String(enabled));
      updateQuickChoiceControl();
      window.refreshBeansQuickChoices?.();
    });
  }

  if (dialog) {
    const title = document.getElementById("confirm-title");
    const message = document.getElementById("confirm-message");
    const cancel = document.getElementById("confirm-cancel");
    const accept = document.getElementById("confirm-accept");

    window.beansConfirm = ({ title: heading, message: copy, confirmLabel, danger = false }) => new Promise((resolve) => {
      title.textContent = heading;
      message.textContent = copy;
      accept.textContent = confirmLabel;
      accept.classList.toggle("danger", danger);
      finishConfirmation = resolve;
      dialog.showModal();
    });

    cancel.addEventListener("click", () => dialog.close("cancel"));
    accept.addEventListener("click", () => dialog.close("confirm"));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      dialog.close("cancel");
    });
    dialog.addEventListener("close", () => {
      if (finishConfirmation) finishConfirmation(dialog.returnValue === "confirm");
      finishConfirmation = null;
    });
  }

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;

    if (form.matches(".new-chat-form")) {
      event.preventDefault();
      const button = form.querySelector("button[type='submit']");
      if (button?.disabled) return;
      if (button) button.disabled = true;
      try {
        const response = await fetch(form.action, {
          method: "POST",
          body: new FormData(form),
          headers: {
            "X-CSRFToken": decodeURIComponent(cookie("csrftoken")),
            "X-Requested-With": "XMLHttpRequest",
            "Accept": "application/json",
          },
        });
        if (!response.ok) throw new Error("Couldn’t start a new chat. Please try again.");
        const data = await response.json();
        const conversationDocument = new DOMParser().parseFromString(data.conversation_html, "text/html");
        const conversation = conversationDocument.querySelector("#conversation");
        const entryDocument = new DOMParser().parseFromString(data.chat_entry_html, "text/html");
        const entry = entryDocument.querySelector(".chat-entry");
        const activePanel = document.querySelector(".conversation, .welcome-screen");
        const chatList = document.querySelector(".chat-list");
        if (!conversation || !entry || !activePanel || !chatList) throw new Error("The new chat response was incomplete.");

        activePanel.replaceWith(conversation);
        chatList.querySelector(".empty-history")?.remove();
        chatList.querySelectorAll(".chat-link.selected").forEach((link) => link.classList.remove("selected"));
        chatList.prepend(entry);
        const chatId = new URL(data.url, window.location.href).searchParams.get("chat");
        window.history.pushState({ chatId }, "", data.url);
        window.initBeansChat?.();
        document.getElementById("answer-input")?.focus();
      } catch (error) {
        window.alert(error.message || "Couldn’t start a new chat. Please try again.");
      } finally {
        if (button?.isConnected) button.disabled = false;
      }
      return;
    }

    if (form.matches(".delete-chat-form")) {
      event.preventDefault();
      const chatTitle = form.querySelector(".delete-chat-button")?.getAttribute("aria-label")?.replace(/^Delete\s+/, "") || "this chat";
      const confirmed = await window.beansConfirm({
        title: "Delete this chat?",
        message: `“${chatTitle}” and its order history will be permanently deleted.`,
        confirmLabel: "Delete chat",
        danger: true,
      });
      if (confirmed) HTMLFormElement.prototype.submit.call(form);
    }
  });

  window.addEventListener("popstate", () => window.location.reload());
})();
