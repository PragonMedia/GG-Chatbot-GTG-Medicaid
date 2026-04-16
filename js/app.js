// Helper function to preserve all original URL parameters when modifying URL
// This ensures tracking parameters (bbg_*, mb, account, angle, key, channel, etc.) are never lost
function preserveUrlParams(url) {
  // Restore original parameters from sessionStorage
  const storedParams = sessionStorage.getItem("original_url_params");
  if (storedParams) {
    try {
      const originalParams = JSON.parse(storedParams);
      // Add all original parameters that aren't already in the URL
      // This preserves tracking parameters that might have been lost
      for (const [k, v] of Object.entries(originalParams)) {
        if (!url.searchParams.has(k) && v != null && v !== "") {
          url.searchParams.set(k, v);
        }
      }
    } catch (e) {
      console.error("Error preserving original params:", e);
    }
  }
  return url;
}

// Show loader on phone button (called before fetching number.php)
function setPhoneButtonLoading(loading) {
  const link = document.getElementById("phone-number");
  const textEl = document.getElementById("phone_retreaver");
  if (!link || !textEl) return;
  if (loading) {
    link.classList.add("phone-number-loading");
    link.href = "javascript:void(0)";
    link.style.pointerEvents = "none";
    textEl.textContent = "Loading...";
  } else {
    link.classList.remove("phone-number-loading");
    link.style.pointerEvents = "";
  }
}

// Reactive phone number update - called ONLY when we are about to show the phone step (qualified users).
// 1) Get publisher number from number.php and set href (so Ringba knows who to associate with).
// 2) Then load Ringba (only after href is set).
// 3) Only enable the phone button when BOTH number.php is done AND Ringba script has loaded.
async function updatePhoneNumberReactive() {
  if (!window.updatePhoneNumberInDOM) return;

  const link = document.getElementById("phone-number");
  const textEl = document.getElementById("phone_retreaver");
  if (!link || !textEl) return;

  // Loader only: don't set any number until number.php and Ringba are done (avoids visible "replace" on frontend).
  setPhoneButtonLoading(true);

  try {
    let url = "./number.php";
    if (window.domainRouteData && window.domainRouteData.routeData && window.domainRouteData.routeData.phoneNumber) {
      const raw = String(window.domainRouteData.routeData.phoneNumber).replace(/\D/g, "");
      url += "?phoneNumber=" + encodeURIComponent(raw);
    }
    const response = await fetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json" },
    });

    const data = response.ok ? await response.json() : null;
    if (data && data.success && data.phone_number) {
      const raw = String(data.phone_number).replace(/\D/g, "");
      const formatted = data.formatted_number || (raw.length >= 11 ? "+1 (" + raw.slice(1, 4) + ") " + raw.slice(4, 7) + "-" + raw.slice(7, 11) : raw);
      window.updatePhoneNumberInDOM(raw, formatted);
      window.phoneNumberData = { phone_number: raw, formatted_number: formatted };
    }

    // Ringba must see the publisher number (href) before we load their script. Href is now set above.
    // Load Ringba and wait for script to load before enabling the button.
    await loadRingba();
  } catch (error) {
    console.error("Error fetching phone number or loading Ringba (qualified step):", error);
  } finally {
    setPhoneButtonLoading(false);
  }
}

// Function to extract domain and route from current URL
function getDomainAndRoute() {
  const url = new URL(window.location.href);
  let domain = url.hostname;

  // Remove www. prefix if present
  domain = domain.replace(/^www\./, "");

  // Extract route from pathname
  const path = url.pathname;
  const pathSegments = path
    .split("/")
    .filter((segment) => segment && !segment.includes("."));
  const route = pathSegments[0] || "";

  return { domain, route };
}

// Function to fetch route data from API
async function fetchRouteData(domain, route) {
  if (!domain || !route) {
    return null;
  }

  try {
    const apiUrl = `/api/v1/domain-route-details?domain=${encodeURIComponent(
      domain
    )}&route=${encodeURIComponent(route)}`;
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Error fetching route data:", error);
    return null;
  }
}

// Global variable to store ringbaID
let ringbaID = "CAd4c016a37829477688c3482fb6fd01de"; // Fallback default

// Fetch route data on page load (saved for phone number when qualified - number.php is NOT called on load)
(async function initRingbaID() {
  // Use the function to get domain and route from URL
  const { domain, route } = getDomainAndRoute();

  if (domain && route) {
    const apiData = await fetchRouteData(domain, route);

    if (apiData && apiData.success && apiData.routeData) {
      // Save full route data for use when we show phone step (qualified users only)
      window.domainRouteData = apiData;
      if (apiData.routeData.ringbaID) {
        ringbaID = apiData.routeData.ringbaID;
        console.log("ringbaID from API:", ringbaID);
      } else {
        console.log("ringbaID from fallback:", ringbaID);
      }
    } else {
      console.log("ringbaID from fallback:", ringbaID);
    }
  } else {
    console.log("ringbaID from fallback:", ringbaID);
  }
})();

// Track Ringba trigger - POST to API when we trigger Ringba (domain required).
function trackRingbaTrigger() {
  const domain = (window.location.hostname || "").replace(/^www\./, "").trim();
  if (!domain) return;
  fetch("/api/v1/track/ringba-trigger", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ domain }),
    credentials: "include",
  }).catch((err) => console.error("Ringba trigger track error:", err));
}

// Load Ringba - returns a Promise that resolves when the script has loaded (so we only enable the phone button after Ringba is done).
const loadRingba = () => {
  trackRingbaTrigger();
  return new Promise((resolve, reject) => {
    if (document.querySelector('script[src*="b-js.ringba.com"]')) {
      resolve();
      return;
    }
    var script = document.createElement("script");
    script.src = `//b-js.ringba.com/${ringbaID}`;
    let timeoutId = setTimeout(addRingbaTags, 1000);
    script.onload = function () {
      clearTimeout(timeoutId);
      addRingbaTags();
      resolve();
    };
    script.onerror = () => reject(new Error("Ringba script failed to load"));
    document.head.appendChild(script);
  });
};

// Function to add tags - with age parameter and gtg added
function addRingbaTags() {
  let qualifiedValue =
    new URL(window.location.href).searchParams.get("qualified") || "unknown";
  let ageValue =
    new URL(window.location.href).searchParams.get("age") || "unknown";

  // Get gtg value from localStorage (set by gtg analysis script)
  let gtgValue = localStorage.getItem("gtg");

  // Initialize rgba_tags array if it doesn't exist
  window._rgba_tags = window._rgba_tags || [];

  // Push individual tags as separate objects
  window._rgba_tags.push({ type: "RT" });
  window._rgba_tags.push({ track_attempted: "yes" });
  window._rgba_tags.push({ qualified: qualifiedValue });
  window._rgba_tags.push({ age: ageValue });

  // Only add gtg parameter if it exists (not null/undefined)
  if (gtgValue !== null && gtgValue !== undefined && gtgValue !== "") {
    window._rgba_tags.push({ gtg: gtgValue });
  }

  console.log("Sending initial tags to Ringba:", {
    type: "RT",
    track_attempted: "yes",
    qualified: qualifiedValue,
    age: ageValue,
    gtg: gtgValue,
  });

  var intervalId = setInterval(() => {
    if (window.testData && window.testData.rtkcid !== undefined) {
      // Push click-related tags
      window._rgba_tags.push({ clickid: window.testData.rtkcid });
      window._rgba_tags.push({ qualified: qualifiedValue });
      window._rgba_tags.push({ age: ageValue });

      // Only add gtg parameter if it exists (not null/undefined)
      if (gtgValue !== null && gtgValue !== undefined && gtgValue !== "") {
        window._rgba_tags.push({ gtg: gtgValue });
      }

      console.log("Sending click tags to Ringba:", {
        clickid: window.testData.rtkcid,
        qualified: qualifiedValue,
        age: ageValue,
        gtg: gtgValue,
      });
      clearInterval(intervalId);
    }
  }, 500);
}

function startCountdown() {
  var timeLeft = 30;
  var countdownElement = document.getElementById("countdown");
  var countdownInterval = setInterval(function () {
    var minutes = Math.floor(timeLeft / 60);
    var seconds = timeLeft % 60;
    var formattedTime =
      (minutes < 10 ? "0" : "") +
      minutes +
      ":" +
      (seconds < 10 ? "0" : "") +
      seconds;
    countdownElement.innerHTML = formattedTime;
    if (timeLeft <= 0) {
      clearInterval(countdownInterval);
    }
    timeLeft--;
  }, 1000);
}

function loadImages() {
  let images = document.querySelectorAll(".lazyloading");
  images.forEach((image) => {
    if (image.dataset.src) {
      image.src = image.dataset.src;
    }
  });
}

let speed = 750;

function showDisqualifiedEnding(messageSelector) {
  scrollToBottom();
  $("#agentBlock4 .agent-chat").prepend(typingEffect());
  $("#agentBlock4").removeClass("hidden");
  scrollToBottom();
  setTimeout(function () {
    $(".temp-typing").remove();
    $(messageSelector).removeClass("hidden").after(typingEffect());
    scrollToBottom();
    setTimeout(function () {
      $(".temp-typing").remove();
      $("#disconnected").removeClass("hidden");
      scrollToBottom();
    }, speed);
  }, speed);
}

function showQualifiedCongratulationsFlow() {
  (async function () {
    await updatePhoneNumberReactive();
    scrollToBottom();
    $("#agentBlock4 .agent-chat").prepend(typingEffect());
    $("#agentBlock4").removeClass("hidden");
    scrollToBottom();
    setTimeout(function () {
      $(".temp-typing").remove();
      $("#msg13").removeClass("hidden").after(typingEffect());
      scrollToBottom();
      setTimeout(function () {
        $(".temp-typing").remove();
        $("#msg14").removeClass("hidden").after(typingEffect());
        scrollToBottom();
        setTimeout(function () {
          $(".temp-typing").remove();
          $("#msg15").removeClass("hidden").after(typingEffect());
          scrollToBottom();
          setTimeout(function () {
            $(".temp-typing").remove();
            $("#msg17").before(typingEffect());
            scrollToBottom();
            setTimeout(function () {
              $(".temp-typing").remove();
              $("#msg17").removeClass("hidden");
              scrollToBottom();
              startCountdown();
            }, 750);
          }, speed);
        }, speed);
      }, speed);
    }, speed);
  })();
}

loadImages();

function showMedicaidQuestion() {
  $("#agentAvatar1").css("visibility", "hidden");
  $("#agentBlock_q2").removeClass("hidden");
  $("#agentBlock_q2 .agent-chat").prepend(typingEffect());
  scrollToBottom();
  setTimeout(function () {
    $(".temp-typing").remove();
    $("#msg_q2_2").removeClass("hidden").after(typingEffect());
    scrollToBottom();
    setTimeout(function () {
      $(".temp-typing").remove();
      $("#msg_q2_3").removeClass("hidden");
      scrollToBottom();
    }, speed);
  }, speed);
}

setTimeout(function () {
  $("#initTyping").remove();
  $("#msg1").removeClass("hidden").after(typingEffect());
  setTimeout(function () {
    $(".temp-typing").remove();
    $("#msg3").removeClass("hidden").after(typingEffect());
    scrollToBottom();
    setTimeout(function () {
      $(".temp-typing").remove();
      $("#msg3b").removeClass("hidden").after(typingEffect());
      scrollToBottom();
      $(".temp-typing").remove();
      showMedicaidQuestion();
    }, speed);
  }, speed);
}, speed);

var buttonValue;
var currentStep;

$("button.chat-button").on("click", function () {
  currentStep = $(this).attr("data-form-step");
  buttonValue = $(this).attr("data-form-value");

  if (currentStep == 1 || currentStep == 0) {
    showMedicaidQuestion();
  }

  if (currentStep == 2) {
    $("#msg_q2_3").addClass("hidden");
    $("#userBlock_q2").removeClass("hidden");

    var newUrl = new URL(window.location.href);
    newUrl = preserveUrlParams(newUrl);
    newUrl.searchParams.delete("qualified");

    if (buttonValue == "Yes") {
      $("#msg_medicaid_yes").removeClass("hidden");
      newUrl.searchParams.set("qualified", "yes");
    } else {
      $("#msg_medicaid_no").removeClass("hidden");
      newUrl.searchParams.set("qualified", "no");
    }

    window.history.replaceState({}, "", newUrl);

    if (buttonValue == "No") {
      showDisqualifiedEnding("#msg18_medicaid");
      return;
    }

    // Yes: ask borough question (NYC)
    scrollToBottom();
    $("#agentBlock_q_borough").removeClass("hidden");
    $("#agentBlock_q_borough .agent-chat").prepend(typingEffect());
    scrollToBottom();
    setTimeout(function () {
      $(".temp-typing").remove();
      $("#msg_borough_q").removeClass("hidden").after(typingEffect());
      scrollToBottom();
      setTimeout(function () {
        $(".temp-typing").remove();
        $("#msg_borough_btns").removeClass("hidden");
        scrollToBottom();
      }, speed);
    }, speed);
  }

  if (currentStep == 3) {
    $("#msg_borough_btns").addClass("hidden");
    $("#userBlock_q_borough").removeClass("hidden");

    var boroughUrl = new URL(window.location.href);
    boroughUrl = preserveUrlParams(boroughUrl);
    boroughUrl.searchParams.delete("borough");

    if (buttonValue == "Yes") {
      $("#msg_borough_user_yes").removeClass("hidden");
      boroughUrl.searchParams.set("borough", "yes");
    } else {
      $("#msg_borough_user_no").removeClass("hidden");
      boroughUrl.searchParams.set("borough", "no");
    }

    window.history.replaceState({}, "", boroughUrl);

    if (buttonValue == "No") {
      showDisqualifiedEnding("#msg18_borough");
      return;
    }

    showQualifiedCongratulationsFlow();
  }
});

function scrollToBottom() {
  var object = $("main");
  $("html, body").animate(
    {
      scrollTop:
        object.offset().top + object.outerHeight() - $(window).height(),
    },
    "fast"
  );
}

function typingEffect() {
  string =
    '<div class="temp-typing bg-gray-200 p-3 rounded-lg shadow-xs mt-2 inline-block">';
  string += '<div class="typing-animation">';
  string += '<div class="typing-dot"></div>';
  string += '<div class="typing-dot"></div>';
  string += '<div class="typing-dot"></div>';
  string += "</div>";
  string += "</div>";
  return string;
}

let userId = localStorage.getItem("user_id");
if (!userId) {
  userId = Math.random().toString(36).substring(2) + Date.now().toString(36);
  localStorage.setItem("user_id", userId);
}
