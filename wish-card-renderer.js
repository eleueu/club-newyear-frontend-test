
(() => {
  "use strict";

  const REF_WIDTH = 314;

  const WISH_FONT_MAX = 34;
  const WISH_FONT_MIN = 14;

  const SIGNATURE_FONT_MAX = 26;
  const SIGNATURE_FONT_MIN = 12;

  const FONT_STEP = 0.5;
  const LINE_RATIO = 0.85;

  const FONT_FAMILY = '"Florisel Script"';

  const ANONYMOUS_SIGNATURE =
    "От анонимного участника Клуба классической музыки МГУ";

  const DEFAULT_ZONES = {
    wish: {
      left: 0.14,
      top: 0.25,
      width: 0.72,
      height: 0.43
    },
    signature: {
      left: 0.14,
      top: 0.79,
      width: 0.72,
      height: 0.17
    }
  };

  const CARDS = [
    {
      src: "cards/card-1.png",
      ink: "#3a2a20",
      signature: {
        left: 0.330,
        top: 0.690,
        width: 0.345,
        height: 0.130
      }
    },
    {
      src: "cards/card-2.png",
      ink: "#2a2f4a",
      signature: {
        left: 0.307,
        top: 0.694,
        width: 0.430,
        height: 0.130
      }
    },
    {
      src: "cards/card-3.png",
      ink: "#3a2a20",
      signature: {
        left: 0.307,
        top: 0.698,
        width: 0.440,
        height: 0.150
      }
    },
    {
      src: "cards/card-4.png",
      ink: "#2a2f4a",
      signature: {
        left: 0.280,
        top: 0.690,
        width: 0.490,
        height: 0.130
      }
    }
  ];

  const SANDBOX_LABELS = [
    "Короткая",
    "Анонимная",
    "Длинная",
    "Анонимная"
  ];

  const sandboxMode =
    new URLSearchParams(window.location.search).get("sandbox") === "1";

  const wishCard = document.getElementById("received-wish-card");
  const postcardSurface = wishCard?.querySelector(".received-postcard");
  const wishText = document.getElementById("received-wish-text");
  const wishSignature = document.getElementById("received-wish-signature");
  const sandboxSwitcher = document.getElementById("sandbox-switcher");

  if (
    !wishCard ||
    !postcardSurface ||
    !wishText ||
    !wishSignature
  ) {
    return;
  }

  let currentObjectUrl = null;
  let renderTimeout = null;
  let renderVersion = 0;
  let sandboxCardIndex = 0;

  // Ожидающие запросы на получение готовой PNG-открытки.
  const renderWaiters = [];

  function setState(state) {
    postcardSurface.dataset.wishState = state;
  }

  function resolveRenderWaiters(blob) {
    const waiters = renderWaiters.splice(0);

    waiters.forEach((waiter) => {
      waiter.resolve(blob);
    });
  }

  function rejectRenderWaiters(error) {
    const waiters = renderWaiters.splice(0);

    waiters.forEach((waiter) => {
      waiter.reject(error);
    });
  }

  // В обычном режиме фон выбирается автоматически по хешу.
  // В режиме песочницы фон задаётся выбранным примером.
  function getCardIndex(text, signature) {
    if (sandboxMode) {
      return sandboxCardIndex;
    }

    const source = `${text}|${signature}`;
    let hash = 2166136261;

    for (let i = 0; i < source.length; i++) {
      hash ^= source.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    return (hash >>> 0) % CARDS.length;
  }

  // Переключатель вариантов создаётся только в административной
  // песочнице. Он живёт вне изображения открытки.
  function createSandboxSwitcher() {
    if (!sandboxMode || !sandboxSwitcher) {
      return;
    }

    sandboxSwitcher.hidden = false;
    sandboxSwitcher.innerHTML = "";

    const caption = document.createElement("p");
    caption.className = "sandbox-switcher-caption";
    caption.textContent = "Вариант открытки";

    const buttons = document.createElement("div");
    buttons.className = "sandbox-switcher-buttons";
    buttons.setAttribute("role", "tablist");

    const current = document.createElement("p");
    current.className = "sandbox-switcher-current";
    current.textContent = SANDBOX_LABELS[0];

    CARDS.forEach((_, index) => {
      const button = document.createElement("button");

      button.type = "button";
      button.textContent = String(index + 1);
      button.className = "sandbox-switcher-button";
      button.setAttribute(
        "aria-label",
        `Открытка ${index + 1}: ${SANDBOX_LABELS[index]}`
      );
      button.setAttribute("aria-pressed", String(index === 0));

      button.addEventListener("click", () => {
        sandboxCardIndex = index;

        buttons.querySelectorAll("button").forEach((item, itemIndex) => {
          item.setAttribute(
            "aria-pressed",
            String(itemIndex === index)
          );
        });

        current.textContent = SANDBOX_LABELS[index];

        // Сообщаем script.js, что нужно подменить текст и подпись.
        // Рендерер уже выставил свой индекс — фон будет нужный.
        window.dispatchEvent(
          new CustomEvent("sandbox-card-change", {
            detail: { index }
          })
        );

        scheduleRender();
      });

      buttons.appendChild(button);
    });

    sandboxSwitcher.appendChild(caption);
    sandboxSwitcher.appendChild(buttons);
    sandboxSwitcher.appendChild(current);

    // script.js выставляет индекс перед первым показом открытки.
    window.setSandboxCardIndex = (index) => {
      if (!Number.isInteger(index) || index < 0 || index >= CARDS.length) {
        return;
      }

      sandboxCardIndex = index;

      buttons.querySelectorAll("button").forEach((item, itemIndex) => {
        item.setAttribute(
          "aria-pressed",
          String(itemIndex === index)
        );
      });

      current.textContent = SANDBOX_LABELS[index];
    };
  }

  function zonesFor(card, width, height) {
    const toPixels = (zone) => ({
      left: zone.left * width,
      top: zone.top * height,
      width: zone.width * width,
      height: zone.height * height
    });

    return {
      wish: toPixels({
        ...DEFAULT_ZONES.wish,
        ...card.wish
      }),
      signature: toPixels({
        ...DEFAULT_ZONES.signature,
        ...card.signature
      })
    };
  }

  function setFont(context, px) {
    context.font = `${px}px ${FONT_FAMILY}`;
  }

  function measure(context, text, px) {
    setFont(context, px);
    return context.measureText(text).width;
  }

  function makeItem(context, text, px) {
    return {
      text,
      width: measure(context, text, px)
    };
  }

  function wrapText(context, text, maxWidth, px) {
    const space = measure(context, " ", px);
    const lines = [];

    for (const paragraph of String(text).split("\n")) {
      const words = paragraph.split(/\s+/).filter(Boolean);

      if (words.length === 0) {
        lines.push({ items: [], width: 0 });
        continue;
      }

      let items = [];
      let width = 0;

      const flush = () => {
        if (items.length) {
          lines.push({ items, width });
        }

        items = [];
        width = 0;
      };

      for (const word of words) {
        const item = makeItem(context, word, px);
        const needed = items.length
          ? width + space + item.width
          : item.width;

        if (needed <= maxWidth) {
          items.push(item);
          width = needed;
          continue;
        }

        flush();

        if (item.width <= maxWidth) {
          items = [item];
          width = item.width;
          continue;
        }

        let part = "";

        for (const character of word) {
          const test = part + character;

          if (part && measure(context, test, px) > maxWidth) {
            const done = makeItem(context, part, px);

            lines.push({
              items: [done],
              width: done.width
            });

            part = character;
          } else {
            part = test;
          }
        }

        const rest = makeItem(context, part, px);
        items = [rest];
        width = rest.width;
      }

      flush();
    }

    return { lines, space };
  }

  function fitText(context, text, zone, scale, maxSize, minSize) {
    let size = maxSize;
    let result = null;

    for (; size >= minSize; size -= FONT_STEP) {
      result = wrapText(
        context,
        text,
        zone.width,
        size * scale
      );

      if (
        result.lines.length *
        size *
        scale *
        LINE_RATIO <= zone.height
      ) {
        return { size, ...result };
      }
    }

    size = minSize;

    result = wrapText(
      context,
      text,
      zone.width,
      size * scale
    );

    return { size, ...result };
  }

  function drawLines(context, layout, zone, px, ink) {
    const lineHeight = px * LINE_RATIO;
    const totalHeight = layout.lines.length * lineHeight;

    let y =
      zone.top +
      (zone.height - totalHeight) / 2 +
      lineHeight / 2;

    context.fillStyle = ink;
    context.textAlign = "left";
    context.textBaseline = "middle";

    for (const line of layout.lines) {
      let x = zone.left + (zone.width - line.width) / 2;

      for (const item of line.items) {
        setFont(context, px);
        context.fillText(item.text, x, y);
        x += item.width + layout.space;
      }

      y += lineHeight;
    }
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(
            new Error("Не удалось создать изображение открытки")
          );
        }
      }, "image/png");
    });
  }

  function isStale(version) {
    return version !== renderVersion;
  }

  async function renderPostcard() {
    const text = wishText.textContent.trim();

    if (!text) {
      if (renderWaiters.length) {
        rejectRenderWaiters(
          new Error("Не удалось подготовить открытку: отсутствует текст.")
        );
      }

      return;
    }

    let signature = wishSignature.textContent.trim();

    if (!signature || signature.toLowerCase() === "анонимно") {
      signature = ANONYMOUS_SIGNATURE;
      wishSignature.textContent = signature;
    }

    const version = ++renderVersion;

    const imageIndex = getCardIndex(text, signature);
    const card = CARDS[imageIndex] || CARDS[0];

    postcardSurface.style.setProperty(
      "--wish-card-ink",
      card.ink
    );

    try {
      if (document.fonts && document.fonts.load) {
        await document.fonts.load(
          `24px ${FONT_FAMILY}`,
          text + signature
        );
      }

      const image = new Image();
      image.src = card.src;

      // Ждём полной загрузки и декодирования выбранного фона.
      await image.decode();

      if (isStale(version)) {
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;

      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("Не удалось подготовить изображение");
      }

      context.drawImage(
        image,
        0,
        0,
        canvas.width,
        canvas.height
      );

      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      if (isStale(version)) {
        return;
      }

      const scale = canvas.width / REF_WIDTH;
      const zones = zonesFor(
        card,
        canvas.width,
        canvas.height
      );

      const wishLayout = fitText(
        context,
        text,
        zones.wish,
        scale,
        WISH_FONT_MAX,
        WISH_FONT_MIN
      );

      drawLines(
        context,
        wishLayout,
        zones.wish,
        wishLayout.size * scale,
        card.ink
      );

      const signatureLayout = fitText(
        context,
        signature,
        zones.signature,
        scale,
        Math.min(wishLayout.size, SIGNATURE_FONT_MAX),
        SIGNATURE_FONT_MIN
      );

      drawLines(
        context,
        signatureLayout,
        zones.signature,
        signatureLayout.size * scale,
        card.ink
      );

      // Создаём итоговую PNG с фоном, пожеланием и подписью.
      const blob = await canvasToBlob(canvas);

      if (isStale(version)) {
        return;
      }

      const nextObjectUrl = URL.createObjectURL(blob);

      try {
        // Дополнительно убеждаемся, что итоговый PNG декодируется
        // браузером до того, как открытка получит состояние ready.
        const previewImage = new Image();
        previewImage.src = nextObjectUrl;

        await previewImage.decode();

      } catch (error) {
        URL.revokeObjectURL(nextObjectUrl);
        throw error;
      }

      if (isStale(version)) {
        URL.revokeObjectURL(nextObjectUrl);
        return;
      }

      const previousUrl = currentObjectUrl;
      currentObjectUrl = nextObjectUrl;

      postcardSurface.style.setProperty(
        "--wish-card-image",
        `url("${currentObjectUrl}")`
      );

      postcardSurface.setAttribute("role", "img");
      postcardSurface.setAttribute(
        "aria-label",
        `${text} ${signature}`
      );

      setState("ready");

      if (previousUrl) {
        URL.revokeObjectURL(previousUrl);
      }

      // Передаём готовую PNG функции, которая ожидает её в script.js.
      resolveRenderWaiters(blob);

    } catch (error) {
      console.error("Ошибка создания открытки:", error);

      if (version === renderVersion) {
        postcardSurface.style.setProperty(
          "--wish-card-image",
          `url("${card.src}")`
        );

        postcardSurface.removeAttribute("role");
        postcardSurface.removeAttribute("aria-label");

        setState("failed");

        rejectRenderWaiters(error);
      }
    }
  }

  function scheduleRender() {
    setState("pending");

    clearTimeout(renderTimeout);

    renderTimeout = setTimeout(() => {
      renderPostcard();
    }, 100);
  }

  // Внешний интерфейс для script.js:
  // возвращает Promise, который завершается только после подготовки PNG.
  window.renderWishCard = function () {
    return new Promise((resolve, reject) => {
      renderWaiters.push({ resolve, reject });
      scheduleRender();
    });
  };

  createSandboxSwitcher();

  // Изменение текста или подписи автоматически запускает перерисовку.
  const observer = new MutationObserver(scheduleRender);

  observer.observe(wishText, {
    childList: true,
    characterData: true,
    subtree: true
  });

  observer.observe(wishSignature, {
    childList: true,
    characterData: true,
    subtree: true
  });

  window.addEventListener("pagehide", () => {
    clearTimeout(renderTimeout);

    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
  });

  scheduleRender();
})();
