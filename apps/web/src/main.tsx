import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

class StartupErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { failed: boolean; message: string }
> {
  state = { failed: false, message: "" };

  static getDerivedStateFromError(error: unknown) {
    return {
      failed: true,
      message: error instanceof Error ? error.message : "Unknown startup error"
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("WISAM application startup failed", error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f3f6fb", fontFamily: "Tahoma, Arial, sans-serif" }}>
          <section style={{ maxWidth: 560, padding: 28, borderRadius: 16, background: "#fff", border: "1px solid #e4eaf2", direction: "rtl" }}>
            <h2 style={{ marginTop: 0, color: "#a33" }}>تعذر تشغيل واجهة البرنامج</h2>
            <p style={{ lineHeight: 1.9, color: "#526176" }}>حدث خطأ أثناء تحميل أحد مكونات WISAM. أرسل هذه الرسالة إلى الدعم الفني:</p>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12, background: "#f7f8fa", borderRadius: 8, direction: "ltr" }}>{this.state.message}</pre>
            <button onClick={() => window.location.reload()} style={{ padding: "10px 18px", border: 0, borderRadius: 8, background: "#245fc4", color: "#fff", cursor: "pointer" }}>إعادة المحاولة</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("WISAM startup failed: root element was not found.");
}

let reactMounted = false;
window.addEventListener("error", (event) => {
  if (!reactMounted) {
    rootElement.textContent = "تعذر تحميل ملفات واجهة WISAM. أرسل صورة هذه الشاشة إلى الدعم الفني.";
    console.error("WISAM frontend asset error", event.message, event.filename);
  }
});
window.addEventListener("unhandledrejection", (event) => {
  console.error("WISAM unhandled startup rejection", event.reason);
});

const isTauriDesktop = "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
if ("serviceWorker" in navigator && !isTauriDesktop) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
  });
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <StartupErrorBoundary>
      <App />
    </StartupErrorBoundary>
  </React.StrictMode>
);
reactMounted = true;
