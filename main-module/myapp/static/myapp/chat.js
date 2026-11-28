(() => {
  function initializeChat() {
    const conversation = document.getElementById("conversation");
    if (!conversation || conversation.dataset.initialized === "true") return;
    conversation.dataset.initialized = "true";

    const list = document.getElementById("message-list");
    const form = document.getElementById("answer-form");
    const input = document.getElementById("answer-input");
    const status = document.getElementById("bean-status");
    const stage = document.getElementById("bean-stage");
    const scroller = document.querySelector(".conversation-inner");
    const orderCard = document.getElementById("order-card");
    const backButton = document.getElementById("back-button");
    const sendButton = document.querySelector(".send-button");
    const micButton = document.getElementById("mic-button");
    const help = document.getElementById("voice-help");
    const progressLabel = document.getElementById("progress-label");
    const progressBar = document.getElementById("order-progress-bar");
    const progressFill = document.getElementById("order-progress-fill");
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const speechAvailable = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
    const actionUrl = conversation.dataset.actionUrl;
    let order = JSON.parse(document.getElementById("initial-order").textContent);

  function cookie(name) {
    return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";
  }

  function title(value) {
    return value ? String(value).replace(/\b\w/g, (letter) => letter.toUpperCase()) : "";
  }

  function localDateTimeValue(date) {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  }

  function dateTimeWithOffset(value) {
    const date = new Date(value);
    const offsetMinutes = -date.getTimezoneOffset();
    const sign = offsetMinutes >= 0 ? "+" : "-";
    const hours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, "0");
    const minutes = String(Math.abs(offsetMinutes) % 60).padStart(2, "0");
    return `${value}:00${sign}${hours}:${minutes}`;
  }

  function renderOrder() {
    const fields = [
      ["drink", "Drink"], ["size", "Size"], ["milk_preference", "Milk"],
      ["temperature", "Temperature"], ["extras", "Extras"], ["quantity", "Quantity"],
      ["pickup_time", "Pickup"], ["customer_name", "Name"],
    ];
    const present = fields.filter(([key]) => order[key] !== "" && order[key] !== null && order[key] !== undefined);
    if (!present.length) {
      orderCard.hidden = true;
      return;
    }
    orderCard.hidden = false;
    orderCard.replaceChildren();
    const head = document.createElement("div");
    head.className = "order-card-head";
    const heading = document.createElement("h2");
    heading.textContent = "Order so far";
    head.append(heading);
    if (order.confirmed) {
      const badge = document.createElement("span");
      badge.className = "confirmed-tag";
      badge.textContent = "Confirmed";
      head.append(badge);
    }
    orderCard.append(head);
    const grid = document.createElement("div");
    grid.className = "order-grid";
    present.forEach(([key, label]) => {
      const item = document.createElement("div");
      const name = document.createElement("span");
      name.textContent = label;
      const value = document.createElement("b");
      if (key === "pickup_time") {
        const pickupDate = new Date(order[key]);
        value.textContent = Number.isNaN(pickupDate.getTime())
          ? String(order[key])
          : pickupDate.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      } else {
        value.textContent = key === "quantity" ? String(order[key]) : title(order[key]);
      }
      item.append(name, value);
      if (!order.confirmed) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.dataset.edit = key;
        edit.textContent = "Edit";
        item.append(edit);
      }
      grid.append(item);
    });
    orderCard.append(grid);
  }

  function animateText(element, text) {
    let index = 0;
    element.textContent = "";
    const timer = window.setInterval(() => {
      element.textContent += text[index] || "";
      index += 1;
      scrollToLatest("auto");
      if (index >= text.length) window.clearInterval(timer);
    }, 14);
  }

  function positionBeanBesideLatest() {
    const lastBeanRow = [...list.querySelectorAll(".message-row.bean")].at(-1);
    const target = lastBeanRow?.querySelector(".message-bubble");
    const character = stage.querySelector(".bean-character");
    if (!target || !character) return;
    const targetRect = target.getBoundingClientRect();
    const characterRect = character.getBoundingClientRect();
    const transform = window.getComputedStyle(stage).transform;
    const translatedY = transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
    const characterBaseCenter = characterRect.top + characterRect.height / 2 - translatedY;
    const targetCenter = targetRect.top + targetRect.height / 2;
    stage.style.setProperty("--bean-offset-y", `${Math.max(0, targetCenter - characterBaseCenter)}px`);
  }

  function scrollToLatest(behavior = "smooth") {
    scroller.scrollTo({ top: scroller.scrollHeight, behavior });
    window.requestAnimationFrame(positionBeanBesideLatest);
  }

  function updateComposerState() {
    const complete = order.confirmed;
    const completedSteps = complete ? 8 : Math.min(order.current_step, 8);
    progressLabel.textContent = complete
      ? "Order complete"
      : order.current_step >= 8
        ? "Review your order"
        : `Question ${order.current_step + 1} of 8`;
    progressBar.setAttribute("aria-valuenow", String(completedSteps));
    progressFill.style.width = `${(completedSteps / 8) * 100}%`;
    const pickupTimeStep = !complete && order.current_step === 6;
    input.type = pickupTimeStep ? "datetime-local" : "text";
    input.placeholder = pickupTimeStep ? "Choose pickup date and time" : (complete ? "Order complete" : "Type your answer…");
    if (pickupTimeStep) {
      const now = Date.now();
      const minimum = new Date(now + 20 * 60 * 1000);
      if (minimum.getSeconds() || minimum.getMilliseconds()) minimum.setMinutes(minimum.getMinutes() + 1);
      minimum.setSeconds(0, 0);
      input.min = localDateTimeValue(minimum);
      input.step = "60";
    } else {
      input.removeAttribute("min");
      input.removeAttribute("step");
    }
    input.disabled = complete;
    sendButton.disabled = complete;
    micButton.disabled = complete || !Recognition;
    backButton.disabled = order.current_step === 0 || complete;
  }

  function speak(text) {
    if (window.localStorage.getItem("beans-voice-enabled") === "false" || !speechAvailable) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    stage.classList.add("speaking");
    status.textContent = "Bean is speaking";
    utterance.onend = utterance.onerror = () => {
      stage.classList.remove("speaking");
      status.textContent = order.confirmed ? "Order confirmed" : "Ready when you are";
    };
    window.speechSynthesis.speak(utterance);
  }

  function renderMessages(messages, animateLast) {
    list.replaceChildren();
    messages.forEach((message, index) => {
      const row = document.createElement("article");
      row.className = `message-row ${message.role}`;
      const bubble = document.createElement("div");
      bubble.className = "message-bubble";
      if (animateLast && index === messages.length - 1 && message.role === "bean") {
        animateText(bubble, message.content);
      } else {
        bubble.textContent = message.content;
      }
      row.append(bubble);
      list.append(row);
    });
    scrollToLatest();
  }

  async function sendAction(payload) {
    status.textContent = "Bean is thinking";
    stage.classList.add("thinking");
    try {
      const response = await fetch(actionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": decodeURIComponent(cookie("csrftoken")) },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      order = data.order;
      renderOrder();
      renderMessages(data.messages, true);
      updateComposerState();
      stage.classList.remove("thinking");
      status.textContent = order.confirmed ? "Order confirmed" : "Ready when you are";
      const lastMessage = data.messages[data.messages.length - 1];
      if (lastMessage?.role === "bean") speak(lastMessage.content);
    } catch (error) {
      status.textContent = "Ready when you are";
      stage.classList.remove("thinking");
      stage.classList.remove("speaking");
      window.alert(error.message);
    }
  }

  renderOrder();
  updateComposerState();
  scrollToLatest("auto");

  if (conversation.dataset.speakInitial === "true") {
    const initialGreeting = [...list.querySelectorAll(".message-row.bean .message-bubble")].at(-1);
    if (initialGreeting) {
      const greetingText = initialGreeting.textContent;
      animateText(initialGreeting, greetingText);
      window.setTimeout(() => speak(greetingText), 120);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("welcome");
    window.history.replaceState({}, "", url);
  }

  scroller.addEventListener("scroll", positionBeanBesideLatest, { passive: true });
  window.addEventListener("resize", positionBeanBesideLatest);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const answer = input.type === "datetime-local" ? dateTimeWithOffset(input.value) : input.value.trim();
    if (!answer) return;
    input.value = "";
    sendAction({ action: "answer", answer });
  });

  backButton.addEventListener("click", () => sendAction({ action: "back" }));
  document.getElementById("restart-button").addEventListener("click", () => {
    window.beansConfirm({
      title: "Restart this order?",
      message: "The current coffee order details will be cleared.",
      confirmLabel: "Restart order",
      danger: true,
    }).then((confirmed) => {
      if (confirmed) sendAction({ action: "restart" });
    });
  });
  orderCard.addEventListener("click", (event) => {
    const button = event.target.closest("[data-edit]");
    if (button) sendAction({ action: "edit", field: button.dataset.edit });
  });

  if (!Recognition) {
    micButton.disabled = true;
    micButton.title = "Speech input is not available in this browser";
    help.textContent = "Type your answer · Speech input is not available in this browser";
  } else {
    const recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.onstart = () => {
      status.textContent = "Listening…";
      micButton.setAttribute("aria-pressed", "true");
      micButton.setAttribute("aria-label", "Stop listening");
      stage.classList.add("listening");
    };
    recognition.onresult = (event) => {
      input.value = event.results[0][0].transcript;
      input.focus();
      help.textContent = "Heard: review or edit the text, then send when ready";
      status.textContent = "Review what Bean heard";
    };
    recognition.onerror = () => {
      micButton.setAttribute("aria-pressed", "false");
      micButton.setAttribute("aria-label", "Speak your answer");
      status.textContent = "Couldn’t hear that. Try again or type instead.";
      help.textContent = "Speech wasn’t clear · Tap the microphone to retry or type your answer";
    };
    recognition.onend = () => {
      micButton.setAttribute("aria-pressed", "false");
      micButton.setAttribute("aria-label", "Speak your answer");
      stage.classList.remove("listening");
    };
    micButton.addEventListener("click", () => {
      if (micButton.getAttribute("aria-pressed") === "true") {
        recognition.stop();
        return;
      }
      help.textContent = "Listening… tap the microphone again to retry or type instead";
      try { recognition.start(); } catch (_) { status.textContent = "Already listening…"; }
    });
  }
  }

  window.initBeansChat = initializeChat;
  initializeChat();
})();
