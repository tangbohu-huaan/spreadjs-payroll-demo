<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { navGroups } from "./navigation.js";
import "./style.css";
import "./portal.css";
import "./xlsx.js";
const mobileOpen = ref(false);
const collapsed = ref([]);
const close = () => {
  mobileOpen.value = false;
};
function toggle(section) {
  collapsed.value = collapsed.value.includes(section)
    ? collapsed.value.filter((s) => s !== section)
    : [...collapsed.value, section];
}
onMounted(() => {
  window.addEventListener("hashchange", close);
  import("./routes.js");
});
onUnmounted(() => window.removeEventListener("hashchange", close));
</script>
<template>
  <div class="payroll-app">
    <header class="masthead">
      <div class="mast-left">
        <button
          class="menu-toggle"
          :aria-expanded="mobileOpen"
          aria-controls="left-menu"
          aria-label="打开或关闭导航"
          @click="mobileOpen = !mobileOpen"
        >
          ☰
        </button>
        <a class="wordmark" href="#overview"
          ><i aria-hidden="true" class="brand-mark"></i>Spread<span>JS</span></a
        >
        <span class="product-title">月度算薪系统</span>
      </div>
      <div class="mast-right">
        <a
          href="https://www.grapecity.com.cn/developer/spreadjs"
          target="_blank"
          rel="noopener"
          >SpreadJS 官网 ↗</a
        >
        <label class="role"
          >体验角色
          <select id="role" aria-label="体验角色">
            <option value="operator">算薪经办人</option>
            <option value="editor">模板制作人</option>
            <option value="admin">模板管理员</option>
            <option value="viewer">查看者</option>
          </select></label
        >
      </div>
    </header>
    <div class="layout">
      <button
        v-if="mobileOpen"
        class="menu-shade"
        aria-label="关闭导航"
        @click="close"
      ></button>
      <aside id="left-menu" :class="{ opened: mobileOpen }">
        <nav aria-label="业务导航">
          <section v-for="[group, entries] in navGroups" :key="group">
            <button
              class="nav-group"
              :aria-expanded="!collapsed.includes(group)"
              @click="toggle(group)"
            >
              {{ group
              }}<span aria-hidden="true">{{
                collapsed.includes(group) ? "＋" : "⌄"
              }}</span>
            </button>
            <div v-show="!collapsed.includes(group)">
              <a
                v-for="[id, title, code] in entries"
                :key="id"
                :id="'nav-' + id"
                :href="'#' + id"
                @click="close"
                ><i class="nav-glyph" aria-hidden="true">{{
                  String.fromCodePoint(parseInt(code, 16))
                }}</i
                >{{ title }}</a
              >
            </div>
          </section>
        </nav>
      </aside>
      <main>
        <div id="crumb"></div>
        <section id="view" aria-live="polite">正在打开工作区…</section>
      </main>
    </div>
    <div id="notice" hidden role="alert"></div>
    <div id="busy" hidden role="status">
      <div><i></i><span>正在处理…</span></div>
    </div>
    <dialog id="dialog"></dialog>
  </div>
</template>
