# 后台媒体压缩任务

任务逐个处理站内 `uploads/images` 和 `uploads/audio` 的存量文件。压缩副本放在 `uploads/.optimized`，API 用原链接提供压缩后的内容，图片和歌曲管理页显示实际下发的大小。访问 `/uploads/original/images/文件名` 会读取服务器留存的原图。歌曲仍支持拖动进度条。数据库、内容历史及媒体链接沿用原有记录。

- 从 1 MiB 起处理静态 JPEG、PNG、WebP、GIF 和 AVIF，最长边缩至 2560 像素，编码为质量 82 的 WebP。跳过动图和当前网站设置中的 Logo、图标及二维码。新上传的照片和封面在上传时生成压缩副本。
- 从 5 MiB 起检查 FLAC、WAV 和 M4A。确认是无损音频后转成 192 kbps MP3，保留 FFmpeg 可映射的曲目信息。MP3 播放/下载版本为有损音频。
- 压缩结果至少小 10% 才发布。发生单文件错误时保留原件、记录失败并继续处理。已经发布的压缩副本会在重跑时复用。

## 扫描和启动

先部署包含压缩路由的 API 版本，再安装后台任务。服务器需在 `PATH` 上提供带 `libmp3lame` 的 FFmpeg，`ffmpeg -encoders` 可检查。图片使用项目已有的 Sharp。

在应用的 `apps/server` 目录，用 `artist-wiki` 用户和应用相同的 `WEB_ORIGIN` 环境运行预览。默认连接本地 API 的 3007 端口，可用 `--site-url` 覆盖。预览报告候选数及原始字节数，编码后才能知道实际节省量。

```sh
/opt/artist-wiki/runtime/bin/node scripts/optimize-uploads.mjs
```

将仓库的 `deploy/media/` 中两个 systemd 单元安装到 `/etc/systemd/system/`，然后运行：

```sh
systemctl daemon-reload
systemctl start --no-block artist-wiki-media-optimize.service
journalctl -u artist-wiki-media-optimize.service -f
```

需要每天后台执行时启用定时器，默认北京时间凌晨 4 点。定时任务保留原件，生成压缩副本会占用额外磁盘空间。压缩文件走原来的 `/uploads/` 代理，外部缓存中的旧版本会在缓存到期后更新。

```sh
systemctl enable --now artist-wiki-media-optimize.timer
systemctl list-timers artist-wiki-media-optimize.timer
```

## 归档无损音频和释放磁盘

需要腾出服务器磁盘时，可以把无损音频归档到另一块磁盘或已挂载的备份存储。图片原件留在站内供点击查看。归档目录必须已存在且位于 `uploads` 树之外，`artist-wiki` 需要写权限。使用前确认挂载已生效，同盘归档仅移动占用位置。归档中的无损音频按站点备份权限管理。

暂停压缩定时器并确认压缩服务与备份服务都已结束，在空闲时段用 `artist-wiki` 用户和同样的 API 环境运行：

```sh
/opt/artist-wiki/runtime/bin/node scripts/optimize-uploads.mjs --apply --archive-dir /mnt/media-archive/artist-wiki
```

脚本先通过本地 API 确认音频原地址已提供压缩版，然后复制并校验原件 SHA-256，最后才移走 `uploads` 里的音频原件。归档文件保留 `audio/` 下的原文件名。留存该独立归档，常规站点备份此后会保存 `uploads` 里的压缩副本。

如需恢复某个原件，先按原目录和文件名从归档复制回 `uploads` 并确认可读，再移走 `uploads/.optimized` 中对应的压缩副本。整个服务器回滚到压缩功能加入之前的版本时，先恢复各原件，旧版 API 依赖这些原始路径。
