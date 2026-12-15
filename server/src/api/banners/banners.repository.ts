/**
 * ============================================================================
 * 模块：API 板块 / 轮播数据文件仓储（server/src/api/banners/banners.repository.ts）
 * 职责：server/runtime_data/banners.json 的读/序列化/原子写。
 *       site/index/data/banners.js 仅作为首次迁移的只读种子，运行时不再写前端
 *       部署产物（避免 git 脏工作区、只读容器、Nginx 与 app 各持副本等问题）。
 *       文件 0600 / 目录 0700；写入保留 .bak；损坏时回退备份或种子。
 * 依赖：node:fs / node:path / @nestjs/common Logger。
 * 导出：BannersFileRepository（实现）、BANNER_SLIDES_REPOSITORY（DI 令牌）。
 * ============================================================================
 */
import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

/** BannerLink / BannerSlideRecord —— 数据契约（与前端四接口一致） */
export interface BannerLink {
  label?: string;
  href: string;
}
export interface BannerSlideRecord {
  organizer?: string;
  title: string;
  description?: string;
  link?: BannerLink | null;
}

/** 种子文件中提取 JSON 数组的正则（兼容历史 banners.js 格式） */
const SEED_PATTERN = /DATA_BANNERS\s*=\s*(\[[\s\S]*?\])\s*;?\s*$/;

/** FILE_MODE / DIR_MODE —— 运行时数据权限 */
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;

/**
 * BannersFileRepository —— 轮播文件仓储实现
 * 生命周期：Nest 单例。
 */
@Injectable()
export class BannersFileRepository {
  private readonly logger = new Logger('BannersFile');

  constructor(
    private readonly bannersFile: string,
    private readonly seedFile: string,
  ) {}

  /** read —— 读取数据；文件不存在时从种子迁移；损坏时回退 .bak / 种子 */
  read(): BannerSlideRecord[] {
    if (!fs.existsSync(this.bannersFile)) {
      const seeded = this._readSeed();
      this.write(seeded);
      this.logger.log(`轮播数据文件不存在，已从种子迁移 ${seeded.length} 张`);
      return seeded;
    }
    try {
      return this._parse(fs.readFileSync(this.bannersFile, 'utf-8'));
    } catch (error) {
      const backup = this.bannersFile + '.bak';
      if (fs.existsSync(backup)) {
        this.logger.warn('轮播数据文件损坏，已回退 .bak');
        return this._parse(fs.readFileSync(backup, 'utf-8'));
      }
      this.logger.warn(
        `轮播数据文件损坏且无备份，回退种子: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this._readSeed();
    }
  }

  /** write —— 原子写回 JSON（备份旧文件 → 临时文件 0600 → rename） */
  write(slides: BannerSlideRecord[]): void {
    const dir = path.dirname(this.bannersFile);
    fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    if (fs.existsSync(this.bannersFile)) {
      try {
        fs.copyFileSync(this.bannersFile, this.bannersFile + '.bak');
      } catch (_e) {
        /* 备份失败不阻断主写入 */
      }
    }
    const tmp = this.bannersFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(slides, null, 2) + '\n', { mode: FILE_MODE });
    fs.renameSync(tmp, this.bannersFile);
    try {
      fs.chmodSync(this.bannersFile, FILE_MODE);
    } catch (_e) {
      /* 非 POSIX 文件系统忽略 */
    }
    this.logger.log(`已写回轮播数据 ${slides.length} 张 -> ${path.basename(this.bannersFile)}`);
  }

  /** _parse —— 解析 JSON 或历史 JS 数据格式 */
  private _parse(content: string): BannerSlideRecord[] {
    const text = content.trim();
    let parsed: unknown;
    if (text.startsWith('[') || text.startsWith('{')) {
      parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parsed = (parsed as { slides?: unknown }).slides;
      }
    } else {
      const match = content.match(SEED_PATTERN);
      if (!match) {
        throw new Error('未找到 DATA_BANNERS 赋值');
      }
      parsed = JSON.parse(match[1]);
    }
    if (!Array.isArray(parsed)) {
      throw new Error('数据段不是数组');
    }
    return parsed as BannerSlideRecord[];
  }

  /** _readSeed —— 读取只读种子文件（首次迁移用） */
  private _readSeed(): BannerSlideRecord[] {
    if (!fs.existsSync(this.seedFile)) {
      throw new Error(`轮播种子文件不存在: ${this.seedFile}`);
    }
    return this._parse(fs.readFileSync(this.seedFile, 'utf-8'));
  }
}

/** BANNER_SLIDES_REPOSITORY —— 仓储抽象的 DI 令牌 */
export const BANNER_SLIDES_REPOSITORY = Symbol('BANNER_SLIDES_REPOSITORY');
