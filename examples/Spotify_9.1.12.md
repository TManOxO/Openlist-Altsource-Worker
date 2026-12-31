# 只改某一份 IPA 的範例（sidecar）

把這個檔案改名成 `<IPA 檔名>.md`，放在同一個資料夾，就只影響那一份 IPA。

例如 `Spotify_9.1.12.ipa` 旁邊放 `Spotify_9.1.12.md`：

```markdown
bundle: .login.fix
subtitle: 解決登入問題（先安裝這一版）
developer: Example Mods
---
這一版是舊版 Spotify，用來解決最新版無法登入的問題。
先安裝這一版登入，再更新到新版即可。
```

結果：

- `bundleIdentifier` 會變成 `com.spotify.client.login.fix`（後綴自訂）
- 同資料夾其他 IPA 完全不受影響
- `README.md` 不會有這個效果（README 只借正文當介紹）

可用欄位：`name` / `subtitle` / `developer` / `category` / `bundle` / `tint` / `description`
