<template>
  <el-dialog v-model="loginVisible" class="loginDialog" title="工作区登录" width="min(920px, calc(100vw - 32px))" alignCenter appendToBody destroyOnClose :closeOnClickModal="false" @closed="clearCredentials">
  <div class="loginPage">
    <div class="loginArtwork" aria-hidden="true"><span v-html="logoSvg" /></div>
    <section class="loginCard">
      <div class="brand">
        <span class="brandMark" v-html="logoSvg" />
        <h1>naonao</h1>
        <p>登录后开始创作</p>
      </div>
      <el-form class="form" @submit.prevent="submit">
        <el-input v-model="password" type="password" showPassword aria-label="工作区密码" placeholder="请输入部署时设置的工作区密码" maxlength="256" autocomplete="current-password" size="large" />
        <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon />
        <el-button class="submit" type="primary" size="large" :loading="submitting" :disabled="!canSubmit" nativeType="submit">登录</el-button>
      </el-form>
      <p class="footer">© {{ year }} naonao</p>
    </section>
  </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { loginVisible, platformLogin } from "@/lib/platformAuth";
import logoSvg from "@toonflow/assets/logo.svg?raw";

const password = ref("");
const submitting = ref(false);
const error = ref("");
const year = new Date().getFullYear();
const canSubmit = computed(() => !submitting.value && !!password.value);

function clearCredentials() {
  password.value = "";
  error.value = "";
}

async function submit() {
  if (!canSubmit.value) return;
  submitting.value = true;
  error.value = "";
  try {
    await platformLogin({ password: password.value });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "登录失败，请重试";
  } finally { submitting.value = false; }
}
</script>

<style lang="scss" scoped>
.loginPage {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  place-items: center;
  min-height: 440px;
  padding: 0;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);

  .loginArtwork {
    display: grid;
    place-items: center;
    align-self: stretch;
    border-radius: 20px;
    background: radial-gradient(ellipse at 25% 20%, #dfeded, transparent 65%), linear-gradient(145deg, #f4efe7, #c7d3da);
    span { width: 45%; opacity: 0.65; }
    :deep(svg) { width: 100%; height: auto; }
  }

  @media (max-width: 680px) {
    grid-template-columns: minmax(0, 1fr);
    .loginArtwork { display: none; }
  }

  .loginCard {
    box-sizing: border-box;
    min-width: 0;
    width: min(400px, 100%);
    padding: 40px clamp(8px, 4vw, 32px) 24px;
    border: 0;
    border-radius: 16px;
    background: var(--el-bg-color-overlay);
    box-shadow: none;

    .brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      margin-bottom: 28px;

      .brandMark {
        display: inline-flex;
        width: 56px;
        height: 56px;
        align-items: center;
        justify-content: center;

        :deep(svg) { width: 100%; height: 100%; }
      }

      h1 {
        margin: 0;
        font-size: 24px;
        letter-spacing: 1px;
      }

      p {
        margin: 0;
        text-align: center;
        color: var(--el-text-color-secondary);
        font-size: 14px;
      }
    }

    .form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .submit { width: 100%; }

    .footer {
      margin: 24px 0 0;
      color: var(--el-text-color-placeholder);
      font-size: 12px;
      text-align: center;
    }
  }
}
</style>
