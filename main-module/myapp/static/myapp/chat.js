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
    const conversationLayout = document.getElementById("conversation-layout");
    const backButton = document.getElementById("back-button");
    const sendButton = document.querySelector(".send-button");
    const micButton = document.getElementById("mic-button");
    const help = document.getElementById("voice-help");
    const progressLabel = document.getElementById("progress-label");
    const progressBar = document.getElementById("order-progress-bar");
    const progressFill = document.getElementById("order-progress-fill");
    const quickChoices = document.getElementById("quick-choices");
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const speechAvailable = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
    const actionUrl = conversation.dataset.actionUrl;
    let order = JSON.parse(document.getElementById("initial-order").textContent);
    let actionPending = false;
    let speechGeneration = 0;

  function cookie(name) {
    return document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1) || "";
  }

  function title(value) {
    return value ? String(value).replace(/\b\w/g, (letter) => letter.toUpperCase()) : "";
  }

  function updateChatLabel() {
    if (!order.chat_title) return;
    const selectedLink = document.querySelector(".chat-link.selected");
    const titleElement = selectedLink?.querySelector(".chat-title");
    if (titleElement) titleElement.textContent = order.chat_title;
    if (selectedLink) {
      selectedLink.title = order.chat_title;
      selectedLink.setAttribute("aria-label", `Open chat: ${order.chat_title}`);
      const deleteButton = selectedLink.closest(".chat-entry")?.querySelector(".delete-chat-button");
      deleteButton?.setAttribute("aria-label", `Delete ${order.chat_title}`);
      deleteButton?.setAttribute("title", "Delete chat");
    }
  }

  function voicePrompt() {
    return input.type === "datetime-local" ? "Speak pickup date and time" : "Speak your answer";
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

  function parseSpokenPickupDate(transcript) {
    const text = transcript.toLowerCase()
      .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
      .replace(/[,.]/g, " ")
      .replace(/\b(a|p)\s+m\b/g, "$1m")
      .replace(/\s+/g, " ")
      .trim();
    const now = new Date();
    let date = null;
    const relativeDate = text.match(/\b(today|tomorrow)\b/);
    if (relativeDate) {
      date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (relativeDate[1] === "tomorrow" ? 1 : 0));
    }

    const months = [
      ["january", "jan"], ["february", "feb"], ["march", "mar"], ["april", "apr"],
      ["may"], ["june", "jun"], ["july", "jul"], ["august", "aug"],
      ["september", "sep", "sept"], ["october", "oct"], ["november", "nov"], ["december", "dec"],
    ];
    const monthNames = months.flat().join("|");
    const monthFirst = text.match(new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})(?:\\s+(\\d{4}))?\\b`));
    const dayFirst = text.match(new RegExp(`\\b(\\d{1,2})\\s+(${monthNames})(?:\\s+(\\d{4}))?\\b`));
    if (!date && (monthFirst || dayFirst)) {
      const match = monthFirst || dayFirst;
      const monthName = monthFirst ? match[1] : match[2];
      const month = months.findIndex((aliases) => aliases.includes(monthName));
      const day = Number(monthFirst ? match[2] : match[1]);
      const year = Number(monthFirst ? match[3] : match[3]) || now.getFullYear();
      date = new Date(year, month, day);
      if (date.getMonth() !== month || date.getDate() !== day) return null;
    }

    const numericDate = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (!date && numericDate) {
      if (numericDate[1]) {
        date = new Date(Number(numericDate[1]), Number(numericDate[2]) - 1, Number(numericDate[3]));
      } else {
        const yearText = numericDate[6];
        const year = yearText ? Number(yearText) + (yearText.length === 2 ? 2000 : 0) : now.getFullYear();
        date = new Date(year, Number(numericDate[4]) - 1, Number(numericDate[5]));
      }
      const expectedMonth = numericDate[2] ? Number(numericDate[2]) - 1 : Number(numericDate[4]) - 1;
      const day = numericDate[3] ? Number(numericDate[3]) : Number(numericDate[5]);
      if (!Number.isFinite(date.getTime()) || date.getMonth() !== expectedMonth || date.getDate() !== day) return null;
    }

    if (!date) {
      const weekdayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
      const weekday = text.match(new RegExp(`\\b(?:next\\s+|this\\s+)?(${weekdayNames.join("|")})\\b`));
      if (weekday) {
        const targetDay = weekdayNames.indexOf(weekday[1]);
        const daysAhead = (targetDay - now.getDay() + 7) % 7 || 7;
        date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);
      }
    }
    if (!date) return null;

    let hour;
    let minute;
    const spokenTime = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2})|\s+(\d{2}))?\s*(am|pm)\b/);
    if (spokenTime) {
      const twelveHour = Number(spokenTime[1]);
      if (twelveHour < 1 || twelveHour > 12) return null;
      hour = twelveHour % 12;
      if (spokenTime[4] === "pm") hour += 12;
      minute = Number(spokenTime[2] || spokenTime[3] || 0);
    } else {
      const twentyFourHourTime = text.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/);
      if (twentyFourHourTime) {
        hour = Number(twentyFourHourTime[1]);
        minute = Number(twentyFourHourTime[2]);
      } else if (/\bnoon\b/.test(text)) {
        hour = 12;
        minute = 0;
      } else if (/\bmidnight\b/.test(text)) {
        hour = 0;
        minute = 0;
      } else {
        return null;
      }
    }
    if (hour > 23 || minute > 59) return null;
    date.setHours(hour, minute, 0, 0);
    return localDateTimeValue(date);
  }

  function renderOrder() {
    updateChatLabel();
    const itemFields = [
      ["drink", "Drink"], ["size", "Size"], ["milk_preference", "Milk"],
      ["temperature", "Temperature"], ["extras", "Extras"], ["quantity", "Quantity"],
    ];
    const hasDrinkDetails = order.items?.some((drink) => itemFields.some(([key]) => drink[key] !== "" && drink[key] !== null && drink[key] !== undefined));
    if (!hasDrinkDetails && !order.pickup_time && !order.customer_name) {
      orderCard.hidden = true;
      conversationLayout.classList.remove("has-order");
      return;
    }
    orderCard.hidden = false;
    conversationLayout.classList.add("has-order");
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
    const content = document.createElement("div");
    content.className = "order-card-content";
    orderCard.append(head, content);
    const addDetail = (grid, key, label, value, itemId = null) => {
      if (value === "" || value === null || value === undefined) return;
      const detail = document.createElement("div");
      const name = document.createElement("span");
      name.textContent = label;
      const content = document.createElement("b");
      content.textContent = key === "quantity" ? String(value) : title(value);
      detail.append(name, content);
      if (!order.confirmed) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.dataset.edit = key;
        if (itemId !== null) edit.dataset.itemId = itemId;
        edit.textContent = "Edit";
        detail.append(edit);
      }
      grid.append(detail);
    };

    order.items.forEach((drink, index) => {
      if (!itemFields.some(([key]) => drink[key] !== "" && drink[key] !== null && drink[key] !== undefined)) return;
      const section = document.createElement("section");
      section.className = "order-item";
      const subheading = document.createElement("h3");
      subheading.textContent = `Drink ${index + 1}`;
      section.append(subheading);
      const grid = document.createElement("div");
      grid.className = "order-grid";
      itemFields.forEach(([key, label]) => addDetail(grid, key, label, drink[key], drink.id));
      section.append(grid);
      if (!order.confirmed && !order.is_editing) {
        const removeDrink = document.createElement("button");
        removeDrink.type = "button";
        removeDrink.className = "order-remove-drink";
        removeDrink.dataset.removeDrink = drink.id;
        removeDrink.setAttribute("aria-label", `Remove ${title(drink.drink || `drink ${index + 1}`)} from order`);
        removeDrink.textContent = "Remove drink";
        section.append(removeDrink);
      }
      content.append(section);
    });

    const globalDetails = document.createElement("div");
    globalDetails.className = "order-grid order-global-details";
    if (order.pickup_time) {
      const pickupDate = new Date(order.pickup_time);
      const pickupDisplay = Number.isNaN(pickupDate.getTime())
        ? order.pickup_time
        : pickupDate.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      addDetail(globalDetails, "pickup_time", "Pickup", pickupDisplay);
    }
    addDetail(globalDetails, "customer_name", "Name", order.customer_name);
    if (globalDetails.childElementCount) content.append(globalDetails);

    const canAddDrink = !order.confirmed && !order.is_editing && order.current_step >= 6
      && order.items.some((drink) => drink.quantity !== null && drink.quantity !== undefined);
    if (canAddDrink) {
      const addDrink = document.createElement("button");
      addDrink.type = "button";
      addDrink.className = "order-add-drink";
      addDrink.dataset.addDrink = "true";
      addDrink.textContent = "＋ Add another drink";
      content.append(addDrink);
    }
    content.scrollTop = content.scrollHeight;
  }

  function renderQuickChoices() {
    quickChoices.replaceChildren();
    const enabled = window.localStorage.getItem("beans-quick-choices-enabled") !== "false";
    const choices = order.quick_choices || [];
    quickChoices.hidden = !enabled || choices.length === 0;
    if (quickChoices.hidden) return;
    choices.forEach((choice) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quick-choice";
      button.textContent = title(choice);
      button.disabled = actionPending;
      button.addEventListener("click", () => {
        input.value = "";
        sendAction({ action: "answer", answer: String(choice) });
      });
      quickChoices.append(button);
    });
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
    stage.style.setProperty("--bean-offset-y", `${Math.max(0, targetCenter - characterBaseCenter - 24)}px`);
  }

  function scrollToLatest(behavior = "smooth") {
    scroller.scrollTo({ top: scroller.scrollHeight, behavior });
    window.requestAnimationFrame(positionBeanBesideLatest);
  }

  function updateComposerState() {
    const needsTitle = order.confirmed && !order.title_customized;
    const complete = order.confirmed && order.title_customized;
    const itemCount = Math.max(order.items?.length || 0, 1);
    const totalSteps = itemCount * 7 + 2;
    const completedSteps = complete
      ? totalSteps
      : Math.min(order.current_item_index * 7 + order.current_step, totalSteps);
    progressLabel.textContent = complete
      ? "Order complete"
      : needsTitle
        ? "Name your order"
      : order.current_step >= 9
        ? "Review your order"
        : `Question ${completedSteps + 1} of ${totalSteps}`;
    progressBar.setAttribute("aria-valuemax", String(totalSteps));
    progressBar.setAttribute("aria-valuenow", String(completedSteps));
    progressFill.style.width = `${(completedSteps / totalSteps) * 100}%`;
    const pickupTimeStep = !complete && order.current_step === 7;
    input.type = pickupTimeStep ? "datetime-local" : "text";
    input.placeholder = pickupTimeStep
      ? "Choose pickup date and time"
      : complete
        ? "Order complete"
        : needsTitle
          ? "Name this order to label the chat…"
          : "Type your answer…";
    micButton.setAttribute("aria-label", voicePrompt());
    micButton.title = voicePrompt();
    help.textContent = pickupTimeStep
      ? "Choose a date and time or use the microphone to say one"
      : needsTitle
        ? "Use letters and single spaces. You can type or say the chat name."
        : "Text or voice · Groq helps interpret and respond to your answers";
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
    input.disabled = complete || actionPending;
    sendButton.disabled = complete || actionPending;
    micButton.disabled = complete || actionPending || !Recognition;
    backButton.disabled = actionPending || (order.current_step === 0 && order.current_item_index === 0) || order.confirmed;
    renderQuickChoices();
  }

  function speak(text) {
    if (window.localStorage.getItem("beans-voice-enabled") === "false" || !speechAvailable) return;
    const generation = ++speechGeneration;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    stage.classList.add("speaking");
    status.textContent = "Bean is speaking";
    utterance.onend = utterance.onerror = () => {
      if (generation !== speechGeneration) return;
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
    const lastBeanMessage = [...messages].reverse().find((message) => message.role === "bean");
    ensureOrderTitlePrompt(lastBeanMessage?.content.includes("What would you like to name this order"));
    scrollToLatest();
  }

  function ensureOrderTitlePrompt(promptIsInLatestMessage = false) {
    if (order.confirmed && !order.title_customized) {
      const finalBubble = list.querySelector(".message-row.bean:last-of-type .message-bubble");
      if (!promptIsInLatestMessage && !finalBubble?.textContent.includes("What would you like to name this order")) {
        const row = document.createElement("article");
        row.className = "message-row bean";
        const bubble = document.createElement("div");
        bubble.className = "message-bubble";
        bubble.textContent = "What would you like to name this order so it’s easy to find in your chats?";
        row.append(bubble);
        list.append(row);
      }
    }
  }

  async function sendAction(payload) {
    if (actionPending) return;
    actionPending = true;
    speechGeneration += 1;
    if (speechAvailable) window.speechSynthesis.cancel();
    stage.classList.remove("speaking");
    status.textContent = "Bean is thinking";
    stage.classList.add("thinking");
    quickChoices.querySelectorAll(".quick-choice").forEach((button) => {
      button.disabled = true;
    });
    input.disabled = true;
    sendButton.disabled = true;
    micButton.disabled = true;
    backButton.disabled = true;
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
      scrollToLatest("auto");
      stage.classList.remove("thinking");
      status.textContent = order.confirmed ? "Order confirmed" : "Ready when you are";
      const lastMessage = data.messages[data.messages.length - 1];
      if (lastMessage?.role === "bean") speak(lastMessage.content);
    } catch (error) {
      status.textContent = "Ready when you are";
      stage.classList.remove("thinking");
      stage.classList.remove("speaking");
      window.alert(error.message);
    } finally {
      actionPending = false;
      updateComposerState();
    }
  }

  ensureOrderTitlePrompt();
  renderOrder();
  updateComposerState();
  scrollToLatest("auto");
  window.refreshBeansQuickChoices = () => {
    renderQuickChoices();
    scrollToLatest("auto");
  };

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
  window.addEventListener("pageshow", () => {
    window.requestAnimationFrame(() => scrollToLatest("auto"));
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!input.value.trim()) {
      help.textContent = input.type === "datetime-local"
        ? "Choose or say a pickup date and time before sending"
        : "Type or say an answer before sending";
      return;
    }
    if (input.type === "datetime-local" && input.value < input.min) {
      help.textContent = "Pickup must be at least 20 minutes from now. Choose or say a later time.";
      return;
    }
    const answer = input.type === "datetime-local" ? dateTimeWithOffset(input.value) : input.value.trim();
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
    const removeDrink = event.target.closest("[data-remove-drink]");
    if (removeDrink) {
      sendAction({ action: "remove_drink", item_id: removeDrink.dataset.removeDrink });
      return;
    }
    const addDrink = event.target.closest("[data-add-drink]");
    if (addDrink) {
      sendAction({ action: "add_drink" });
      return;
    }
    const button = event.target.closest("[data-edit]");
    if (button) sendAction({ action: "edit", field: button.dataset.edit, item_id: button.dataset.itemId });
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
      const transcript = event.results[0][0].transcript.trim();
      if (input.type === "datetime-local") {
        const pickupDateTime = parseSpokenPickupDate(transcript);
        if (!pickupDateTime) {
          input.value = "";
          help.textContent = `Heard: ${transcript}. Try “tomorrow at 10:30 AM” or “December 5 at 9 AM”.`;
          status.textContent = "Say a pickup date and time";
          input.focus();
          return;
        }
        input.value = pickupDateTime;
        const spokenDate = new Date(pickupDateTime);
        help.textContent = spokenDate < new Date(input.min)
          ? `Heard ${spokenDate.toLocaleString()}. Pickup must be at least 20 minutes from now.`
          : `Heard pickup: ${spokenDate.toLocaleString()}. Review it, then send.`;
      } else {
        input.value = transcript;
        help.textContent = "Heard: review or edit the text, then send when ready";
      }
      input.focus();
      status.textContent = "Review what Bean heard";
    };
    recognition.onerror = () => {
      micButton.setAttribute("aria-pressed", "false");
      micButton.setAttribute("aria-label", voicePrompt());
      status.textContent = "Couldn’t hear that. Try again or type instead.";
      help.textContent = "Speech wasn’t clear · Tap the microphone to retry or type your answer";
    };
    recognition.onend = () => {
      micButton.setAttribute("aria-pressed", "false");
      micButton.setAttribute("aria-label", voicePrompt());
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
