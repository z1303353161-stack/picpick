/**
 * 下载进度面板：通过长连接把任务交给后台，实时显示进度、完成汇总与失败清单，支持取消和重试失败项。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});
  const { PORT_DOWNLOAD, DL } = PicPick.constants;

  /**
   * @param {object} opts
   * @param {(busy: boolean) => void} opts.onBusyChange 任务开始 / 结束时回调（用于禁用下载按钮）
   * @param {(message: string) => void} opts.toast 面板被隐藏时用提示条告知结果
   * @param {(job) => object} opts.buildRetryJob 根据失败项生成重试任务
   */
  function create(opts) {
    const $ = (id) => document.getElementById(id);
    const panel = $('dl-panel');
    const title = $('dl-title');
    const bar = $('dl-bar');
    const fill = $('dl-fill');
    const status = $('dl-status');
    const failuresList = $('dl-failures');
    const btnCancel = $('dl-cancel');
    const btnRetry = $('dl-retry');
    const btnOpenFolder = $('dl-open-folder');
    const btnClose = $('dl-close');

    let port = null;
    let running = false;
    let lastJob = null;
    let lastFailures = [];

    function setProgress(done, total) {
      const percent = total ? Math.round((done / total) * 100) : 0;
      fill.style.width = `${percent}%`;
      bar.setAttribute('aria-valuenow', String(percent));
    }

    function setRunning(value) {
      running = value;
      panel.dataset.state = value ? 'running' : 'done';
      btnCancel.hidden = !value;
      btnCancel.disabled = false;
      if (opts.onBusyChange) opts.onBusyChange(value);
    }

    function renderFailures(failures) {
      failuresList.replaceChildren(
        ...failures.map((f) => {
          const li = document.createElement('li');
          const name = document.createElement('strong');
          name.textContent = f.fileName;
          const reason = document.createElement('span');
          reason.textContent = f.error;
          li.append(name, reason);
          li.title = f.url;
          return li;
        })
      );
      failuresList.hidden = failures.length === 0;
    }

    function finish(result) {
      setRunning(false);
      // 任务结束后主动断开长连接，不让空闲连接挂在后台
      if (port) {
        try {
          port.disconnect();
        } catch (error) {
          // 连接已由后台断开
        }
      }
      port = null;
      lastFailures = result.failed || [];
      setProgress(result.total, result.total);
      renderFailures(lastFailures);

      let heading;
      let text;
      if (result.cancelled) {
        heading = '下载已取消';
        text = result.zip
          ? '已取消打包，没有生成 ZIP。'
          : `已保存 ${result.succeeded} 张，${lastFailures.length} 张未下载。`;
      } else if (!lastFailures.length) {
        heading = '下载完成';
        text = result.zip
          ? `已保存「${result.savedAs}」，共 ${result.succeeded} 张 PNG。`
          : `已保存 ${result.succeeded} 张 PNG ${result.folder ? `到「${result.folder}」文件夹` : '到下载文件夹'}。`;
      } else if (result.succeeded) {
        heading = '部分图片下载失败';
        text = `成功 ${result.succeeded} 张，失败 ${lastFailures.length} 张${result.zip ? `，已保存「${result.savedAs}」` : ''}。失败原因见下方清单。`;
      } else {
        heading = '下载失败';
        text = result.fatal ? `${result.fatal}。` : `${lastFailures.length} 张图片都没有下载成功，原因见下方清单。`;
      }
      title.textContent = heading;
      status.textContent = text;
      btnRetry.hidden = lastFailures.length === 0;
      btnOpenFolder.hidden = result.succeeded === 0;
      if (panel.hidden && opts.toast) opts.toast(`${heading}：${text}`);
    }

    function handleMessage(message) {
      if (!message) return;
      switch (message.type) {
        case DL.STARTED:
          status.textContent = `正在转换并保存 0 / ${message.total} 张`;
          break;
        case DL.ITEM_DONE:
        case DL.ITEM_FAILED:
          setProgress(message.done, message.total);
          status.textContent = `正在转换并保存 ${message.done} / ${message.total} 张`;
          break;
        case DL.PHASE:
          status.textContent = message.phase === 'zipping' ? '正在打包 ZIP…' : '正在保存 ZIP…';
          break;
        case DL.DONE:
          finish(message);
          break;
        default:
          break;
      }
    }

    /**
     * 开始一个下载任务。
     * @param {{ items: {index:number,url:string,fileName:string}[], options: {folder:string,zip:boolean,zipName:string} }} job
     */
    function start(job) {
      if (running || !job.items.length) return;
      lastJob = job;
      panel.hidden = false;
      title.textContent = job.options.zip ? '正在打包下载' : '正在下载';
      status.textContent = '正在准备…';
      renderFailures([]);
      btnRetry.hidden = true;
      btnOpenFolder.hidden = true;
      setProgress(0, job.items.length);
      setRunning(true);

      try {
        port = chrome.runtime.connect({ name: PORT_DOWNLOAD });
      } catch (error) {
        // 插件在结果页打开期间被重新加载过，旧页面已无法与后台通信
        finish({
          total: job.items.length,
          succeeded: 0,
          failed: job.items.map((item) => ({ ...item, error: '无法连接下载服务' })),
          zip: job.options.zip,
          fatal: '插件已重新加载，请回到商品页重新提取后再下载',
        });
        return;
      }
      port.onMessage.addListener(handleMessage);
      port.onDisconnect.addListener(() => {
        // 后台意外中止（例如插件被重新加载）时给出明确提示
        if (running) {
          finish({
            total: job.items.length,
            succeeded: 0,
            failed: job.items.map((item) => ({ ...item, error: '下载服务中断' })),
            zip: job.options.zip,
            fatal: '下载服务意外中断，请重新加载插件后重试',
          });
        }
      });
      port.postMessage({ type: DL.START, job });
    }

    btnCancel.addEventListener('click', () => {
      if (!running || !port) return;
      port.postMessage({ type: DL.CANCEL });
      btnCancel.disabled = true;
      status.textContent = '正在取消，已开始的图片会处理完…';
    });
    btnRetry.addEventListener('click', () => {
      if (!lastJob || !lastFailures.length) return;
      start(opts.buildRetryJob(lastJob, lastFailures));
    });
    btnOpenFolder.addEventListener('click', () => chrome.downloads.showDefaultFolder());
    btnClose.addEventListener('click', () => {
      // 下载进行中也可以先收起面板，完成后用提示条告知结果
      panel.hidden = true;
    });

    return { start, isRunning: () => running };
  }

  PicPick.downloadPanel = Object.freeze({ create });
})(typeof globalThis !== 'undefined' ? globalThis : self);
