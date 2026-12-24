import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { T } from "./lib/lang";
import { resume } from "./lib/session";
import { shop } from "./shop";
import "./styles.css";

document.title = T(document.title, "OmniSync، هماهنگی موجودی مغازه با سایت و ترب (نمونه)");

resume(shop);
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
