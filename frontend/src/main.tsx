import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { T } from "./lib/lang";
import "./styles.css";

document.title = T(document.title, "OmniSync، هماهنگی موجودی مغازه با سایت و ترب (نمونه)");

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
