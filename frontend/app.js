
const API_URL = "http://localhost:3000";

const $ = (id) => document.getElementById(id);

let studyText = "";
let currentDocument = "";
let flashcards = [];
let flashcardIndex = 0;
let quizQuestions = [];
let quizAnswers = [];

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

// ---------- Navigation ----------

function showPage(pageName) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.toggle("active", page.id === pageName);
  });

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.page === pageName);
  });

  const activeButton = document.querySelector(
    `.nav-btn[data-page="${pageName}"]`
  );

  $("pageTitle").textContent = activeButton
    ? activeButton.textContent.replace(/^[^\w]+/, "").trim()
    : "Dashboard";
}

document.querySelectorAll(".nav-btn").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.go));
});

// ---------- API helper ----------

async function apiRequest(path, payload) {
  const response = await fetch(API_URL + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

// ---------- PDF and TXT upload ----------

$("fileInput").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  $("fileStatus").textContent = "Reading your file...";
  studyText = "";

  try {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error("Please choose a file smaller than 10 MB.");
    }

    const name = file.name.toLowerCase();

    if (name.endsWith(".txt")) {
      studyText = await file.text();
    } else if (name.endsWith(".pdf")) {
      if (!window.pdfjsLib) throw new Error("PDF reader did not load. Refresh the page.");

      const bytes = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;

      if (pdf.numPages > 100) {
        throw new Error("Please use a PDF with 100 pages or fewer.");
      }

      const pages = [];

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push(content.items.map(item => item.str).join(" "));
      }

      studyText = pages.join("\n\n");
    } else {
      throw new Error("Only PDF and TXT files are supported.");
    }

    if (!studyText.trim()) {
      throw new Error("No selectable text found. Scanned PDFs need OCR.");
    }

    studyText = studyText.slice(0, 80000);
    currentDocument = file.name;

    $("notes").value = studyText;
    $("documentTitle").value = file.name.replace(/\.[^.]+$/, "");
    $("fileStatus").textContent = "File read successfully. You can now analyze it.";
  } catch (error) {
    $("fileStatus").textContent = error.message;
  }
});

// ---------- Analyze study material ----------

$("analyzeBtn").addEventListener("click", analyzeMaterial);

async function analyzeMaterial() {
  studyText = $("notes").value.trim();

  if (studyText.length < 30) {
    $("analyzeStatus").textContent = "Please enter at least 30 characters of study material.";
    return;
  }

  if (studyText.length > 80000) {
    $("analyzeStatus").textContent = "Please keep the material under 80,000 characters.";
    return;
  }

  currentDocument = $("documentTitle").value.trim() || "My Study Notes";
  $("analyzeBtn").disabled = true;
  $("analyzeStatus").textContent = "EASYREADS is analyzing your material...";

  try {
    const result = await apiRequest("/api/analyze", { text: studyText });

    $("summaryContent").textContent = result.summary;

    const topics = $("topicsList");
    topics.replaceChildren();

    result.topics.forEach(topic => {
      const li = document.createElement("li");
      li.textContent = topic;
      topics.appendChild(li);
    });

    flashcards = result.flashcards;
    flashcardIndex = 0;
    renderFlashcard();

    saveDocument();
    addActivity(`Analyzed ${currentDocument}`);
    $("analyzeStatus").textContent = "Done! Your summary and flashcards are ready.";
  } catch (error) {
    $("analyzeStatus").textContent = error.message;
  } finally {
    $("analyzeBtn").disabled = false;
  }
}

// ---------- Flashcards ----------

function renderFlashcard() {
  const container = $("flashcardContent");
  container.replaceChildren();

  if (!flashcards.length) {
    container.textContent = "No flashcards yet. Analyze your material first.";
    $("cardCounter").textContent = "0 / 0";
    return;
  }

  const card = flashcards[flashcardIndex];
  const box = document.createElement("div");
  box.className = "flashcard";

  const question = document.createElement("h3");
  question.textContent = card.question;

  const answer = document.createElement("p");
  answer.textContent = "Click to reveal the answer";

  let revealed = false;

  box.addEventListener("click", () => {
    revealed = !revealed;
    answer.textContent = revealed ? card.answer : "Click to reveal the answer";
  });

  box.append(question, answer);
  container.appendChild(box);
  $("cardCounter").textContent = `${flashcardIndex + 1} / ${flashcards.length}`;
}

$("previousCard").addEventListener("click", () => {
  if (!flashcards.length) return;
  flashcardIndex = (flashcardIndex - 1 + flashcards.length) % flashcards.length;
  renderFlashcard();
});

$("nextCard").addEventListener("click", () => {
  if (!flashcards.length) return;
  flashcardIndex = (flashcardIndex + 1) % flashcards.length;
  renderFlashcard();
});

// ---------- Quiz ----------

$("generateQuizBtn").addEventListener("click", generateQuiz);

async function generateQuiz() {
  if (!studyText) {
    $("quizContent").textContent = "Upload or paste study material first.";
    return;
  }

  $("generateQuizBtn").disabled = true;
  $("quizContent").textContent = "Generating your quiz...";

  try {
    const result = await apiRequest("/api/quiz", { text: studyText });
    quizQuestions = result.questions;
    quizAnswers = new Array(quizQuestions.length).fill(null);
    renderQuiz();
  } catch (error) {
    $("quizContent").textContent = error.message;
  } finally {
    $("generateQuizBtn").disabled = false;
  }
}

function renderQuiz() {
  const container = $("quizContent");
  container.replaceChildren();

  quizQuestions.forEach((question, questionIndex) => {
    const block = document.createElement("div");
    block.className = "quiz-question";

    const heading = document.createElement("h3");
    heading.textContent = `${questionIndex + 1}. ${question.question}`;
    block.appendChild(heading);

    question.options.forEach((option, optionIndex) => {
      const button = document.createElement("button");
      button.className = "quiz-option";
      button.textContent = option;

      if (quizAnswers[questionIndex] === optionIndex) {
        button.classList.add("selected");
      }

      button.addEventListener("click", () => {
        quizAnswers[questionIndex] = optionIndex;
        renderQuiz();
      });

      block.appendChild(button);
    });

    container.appendChild(block);
  });

  const submit = document.createElement("button");
  submit.className = "primary";
  submit.textContent = "Submit answers";
  submit.disabled = quizAnswers.some(answer => answer === null);
  submit.addEventListener("click", finishQuiz);
  container.appendChild(submit);
}

function finishQuiz() {
  const correct = quizQuestions.reduce((total, question, index) => {
    return total + (quizAnswers[index] === question.answer ? 1 : 0);
  }, 0);

  const total = quizQuestions.length;
  const percent = Math.round((correct / total) * 100);
  const stats = getStats();

  stats.attempts += 1;
  stats.correct += correct;
  stats.totalQuestions = (stats.totalQuestions || 0) + total;
  stats.points += correct * 10;
  stats.history.unshift({
    date: new Date().toLocaleString(),
    correct,
    total,
    percent
  });
  stats.history = stats.history.slice(0, 10);

  saveStudyDay(stats);
  saveStats(stats);
  updateDashboard();

  const container = $("quizContent");
  container.replaceChildren();

  const heading = document.createElement("h3");
  heading.textContent = `Your score: ${correct} / ${total} (${percent}%)`;
  container.appendChild(heading);

  quizQuestions.forEach((question, index) => {
    const block = document.createElement("div");
    block.className = "quiz-question";

    const title = document.createElement("p");
    title.textContent = `${index + 1}. ${question.question}`;

    const result = document.createElement("p");
    const wasCorrect = quizAnswers[index] === question.answer;
    result.className = "feedback";
    result.textContent =
      `${wasCorrect ? "Correct!" : "Not quite."} Correct answer: ${question.options[question.answer]}. ${question.explanation}`;

    block.append(title, result);
    container.appendChild(block);
  });

  addActivity(`Completed a quiz: ${percent}%`);
}

// ---------- AI Tutor ----------

$("chatForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const question = $("chatInput").value.trim();
  if (!question) return;

  if (!studyText) {
    addChatMessage("tutor", "Please upload or paste study material first.");
    return;
  }

  $("chatInput").value = "";
  addChatMessage("student", question);

  const pending = addChatMessage("tutor", "Thinking...");

  try {
    const result = await apiRequest("/api/chat", {
      text: studyText,
      question
    });
    pending.textContent = result.answer;
  } catch (error) {
    pending.textContent = error.message;
  }
});

function addChatMessage(type, text) {
  const message = document.createElement("div");
  message.className = `message ${type}`;
  message.textContent = text;
  $("chatMessages").appendChild(message);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
  return message;
}

// ---------- Library ----------

function getLibrary() {
  try {
    return JSON.parse(localStorage.getItem("easyreadsLibrary") || "[]");
  } catch {
    return [];
  }
}

function saveDocument() {
  const library = getLibrary();
  const entry = {
    title: currentDocument,
    text: studyText,
    date: new Date().toLocaleDateString()
  };

  const existingIndex = library.findIndex(item => item.title === entry.title);

  if (existingIndex >= 0) library[existingIndex] = entry;
  else library.unshift(entry);

  localStorage.setItem("easyreadsLibrary", JSON.stringify(library));
  renderLibrary();
}

function renderLibrary() {
  const container = $("libraryContent");
  container.replaceChildren();

  const library = getLibrary();
  $("documentsCount").textContent = library.length;

  if (!library.length) {
    container.textContent = "No documents saved yet.";
    return;
  }

  library.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "library-item";

    const info = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = item.title;
    const date = document.createElement("small");
    date.textContent = `Saved ${item.date}`;
    info.append(title, date);

    const actions = document.createElement("div");
    actions.className = "library-actions";

    const open = document.createElement("button");
    open.className = "secondary";
    open.textContent = "Open";
    open.addEventListener("click", () => {
      studyText = item.text;
      currentDocument = item.title;
      $("notes").value = item.text;
      $("documentTitle").value = item.title;
      showPage("upload");
    });

    const remove = document.createElement("button");
    remove.className = "danger";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      const updated = getLibrary();
      updated.splice(index, 1);
      localStorage.setItem("easyreadsLibrary", JSON.stringify(updated));
      renderLibrary();
    });

    actions.append(open, remove);
    row.append(info, actions);
    container.appendChild(row);
  });
}

// ---------- Progress, points and streak ----------

function getStats() {
  try {
    return JSON.parse(localStorage.getItem("easyreadsStats") ||
      '{"attempts":0,"correct":0,"points":0,"history":[],"studyDays":[]}');
  } catch {
    return { attempts: 0, correct: 0, points: 0, history: [], studyDays: [] };
  }
}

function saveStats(stats) {
  localStorage.setItem("easyreadsStats", JSON.stringify(stats));
}

function saveStudyDay(stats) {
  const today = new Date().toISOString().slice(0, 10);
  if (!stats.studyDays.includes(today)) stats.studyDays.push(today);
}

function calculateStreak(stats) {
  const days = new Set(stats.studyDays || []);
  let cursor = new Date();

  const today = cursor.toISOString().slice(0, 10);
  if (!days.has(today)) cursor.setDate(cursor.getDate() - 1);

  let streak = 0;

  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

function addActivity(message) {
  const activity = JSON.parse(localStorage.getItem("easyreadsActivity") || "[]");
  activity.unshift({ message, date: new Date().toLocaleString() });
  localStorage.setItem("easyreadsActivity", JSON.stringify(activity.slice(0, 8)));
  renderActivity();
}

function renderActivity() {
  const activity = JSON.parse(localStorage.getItem("easyreadsActivity") || "[]");
  const container = $("recentActivity");
  container.replaceChildren();

  if (!activity.length) {
    container.textContent = "Your learning activity will appear here.";
    return;
  }

  activity.forEach(item => {
    const p = document.createElement("p");
    p.textContent = `${item.message} — ${item.date}`;
    container.appendChild(p);
  });
}

function updateDashboard() {
  const stats = getStats();
  const accuracy = stats.attempts
    ? Math.round((stats.correct / (stats.attempts * 5)) * 100)
    : 0;

  const streak = calculateStreak(stats);

  $("quizCount").textContent = stats.attempts;
  $("pointsCount").textContent = stats.points;
  $("attempts").textContent = stats.attempts;
  $("correctAnswers").textContent = stats.correct;
  $("accuracy").textContent = `${accuracy}%`;
  $("totalPoints").textContent = stats.points;
  $("streak").textContent = `${streak} days`;
  $("streakCount").textContent = `${streak} days`;

  const history = $("quizHistory");
  history.replaceChildren();

  if (!stats.history.length) {
    history.textContent = "No quiz attempts yet.";
  } else {
    stats.history.forEach(item => {
      const p = document.createElement("p");
      p.className = "history-item";
      p.textContent = `${item.date}: ${item.correct}/${item.total} correct (${item.percent}%)`;
      history.appendChild(p);
    });
  }
}

$("resetProgressBtn").addEventListener("click", () => {
  if (!confirm("Reset all quiz scores, points and study streak?")) return;

  localStorage.removeItem("easyreadsStats");
  localStorage.removeItem("easyreadsActivity");
  updateDashboard();
  renderActivity();
});

// ---------- Initial page load ----------

renderLibrary();
updateDashboard();
renderActivity();
