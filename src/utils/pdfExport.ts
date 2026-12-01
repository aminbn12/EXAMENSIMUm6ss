import { jsPDF } from 'jspdf';
import { ExamGroup, ExamSessionInfo, RoomLayout, Seat, Student } from '../types';
import { computeSupervisorsCount, DEFAULT_SESSION_INFO, getSeatBlockId } from './examLogic';

interface OrderedBlock {
  blockId: string;
  title?: string;
  seats: Seat[];
  rows: number[];
  cols: number;
}

interface RoomNumberingInfo {
  seatNumbers: Map<string, number>;
  blocks: OrderedBlock[];
  activeCount: number;
  totalCount: number;
  pmrCount: number;
  minNumber: number | null;
  maxNumber: number | null;
  groupCounts: Map<string, number>;
}

export interface PdfExportOptions {
  proposalTitle?: string;
  sessionInfo?: ExamSessionInfo;
  groups?: ExamGroup[];
}

const LANDSCAPE_W = 297;
const LANDSCAPE_H = 210;
const PORTRAIT_W = 210;
const PORTRAIT_H = 297;

const hexToRgb = (hex: string): [number, number, number] => {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return [16, 185, 129];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
};

const lightenRgb = (rgb: [number, number, number], factor = 0.72): [number, number, number] => [
  Math.round(rgb[0] + (255 - rgb[0]) * factor),
  Math.round(rgb[1] + (255 - rgb[1]) * factor),
  Math.round(rgb[2] + (255 - rgb[2]) * factor),
];

const darkenRgb = (rgb: [number, number, number], factor = 0.25): [number, number, number] => [
  Math.round(rgb[0] * (1 - factor)),
  Math.round(rgb[1] * (1 - factor)),
  Math.round(rgb[2] * (1 - factor)),
];

const sanitizePdfText = (text: string): string => {
  // jsPDF standard Helvetica supports ISO-8859-1 (Latin-1); replace non-Latin-1 dashes/quotes cleanly
  return text
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...');
};

const slugifyFilename = (text: string): string => {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'export'
  );
};

const formatDateLabel = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatDateFile = (date: Date): string => date.toISOString().split('T')[0];

const buildSessionLine = (session?: ExamSessionInfo, proposalTitle?: string): string | undefined => {
  const parts: string[] = [];
  if (session?.title?.trim()) parts.push(session.title.trim());
  else if (proposalTitle?.trim()) parts.push(`Configuration : ${proposalTitle.trim()}`);

  if (session?.date?.trim()) parts.push(session.date.trim());
  if (session?.time?.trim()) parts.push(session.time.trim());
  if (session?.duration?.trim()) parts.push(`Duree : ${session.duration.trim()}`);

  return parts.length > 0 ? sanitizePdfText(parts.join('  |  ')) : undefined;
};

const getOrderedRoomBlocks = (room: RoomLayout): OrderedBlock[] => {
  const visibleSeats = room.seats.filter(s => !s.isHidden);
  const blocksMap = new Map<string, Seat[]>();

  visibleSeats.forEach(s => {
    const bid = getSeatBlockId(s);
    if (!blocksMap.has(bid)) blocksMap.set(bid, []);
    blocksMap.get(bid)!.push(s);
  });

  const blockIds = Array.from(blocksMap.keys());
  if (room.blockOrder) {
    blockIds.sort((a, b) => {
      const indexA = room.blockOrder!.indexOf(a);
      const indexB = room.blockOrder!.indexOf(b);
      if (indexA === -1 && indexB === -1) return a.localeCompare(b);
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
  } else {
    blockIds.sort();
  }

  return blockIds.map((blockId, index) => {
    const seats = [...blocksMap.get(blockId)!].sort((a, b) =>
      a.row !== b.row ? a.row - b.row : a.col - b.col
    );
    const rows = Array.from(new Set(seats.map(s => s.row))).sort((a, b) => a - b);
    const cols = seats.length > 0 ? Math.max(...seats.map(s => s.col)) + 1 : 0;
    const defaultTitle = blockIds.length > 1 ? `Bloc ${index + 1}` : undefined;
    const title = room.blockNames?.[blockId]?.trim() || defaultTitle;
    return { blockId, title, seats, rows, cols };
  });
};

const computeRoomNumbering = (allRooms: RoomLayout[], targetRoom: RoomLayout): RoomNumberingInfo => {
  let globalOffset = 0;
  for (const r of allRooms) {
    if (r.id === targetRoom.id) break;
    globalOffset += r.seats.filter(s => s.isActive && !s.isHidden).length;
  }

  const blocks = getOrderedRoomBlocks(targetRoom);
  const seatNumbers = new Map<string, number>();
  const groupCounts = new Map<string, number>();
  let counter = globalOffset;
  let minNumber: number | null = null;
  let maxNumber: number | null = null;
  let totalCount = 0;
  let pmrCount = 0;

  for (const block of blocks) {
    for (const seat of block.seats) {
      totalCount++;
      if (seat.isActive) {
        counter++;
        seatNumbers.set(seat.id, counter);
        if (minNumber === null) minNumber = counter;
        maxNumber = counter;
        if (seat.isPmr) pmrCount++;
        if (seat.groupId) {
          groupCounts.set(seat.groupId, (groupCounts.get(seat.groupId) || 0) + 1);
        }
      }
    }
  }

  return {
    seatNumbers,
    blocks,
    activeCount: counter - globalOffset,
    totalCount,
    pmrCount,
    minNumber,
    maxNumber,
    groupCounts,
  };
};

const drawHeader = (doc: jsPDF, pageW: number, dateStr: string, subtitle?: string) => {
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 19, 'F');

  doc.setFillColor(79, 70, 229);
  doc.rect(0, 19, pageW, 1.5, 'F');

  // Brand mark
  doc.setFillColor(79, 70, 229);
  doc.roundedRect(12, 4.5, 10, 10, 2, 2, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.5);
  doc.rect(14.3, 6.8, 5.4, 5.4, 'S');
  doc.line(14.3, 9.5, 19.7, 9.5);
  doc.line(17, 9.5, 17, 12.2);

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('EXAMENSIM PRO', 25, 10.2);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text("PLANIFICATION & CAPACITE DES SALLES D'EXAMEN", 25, 14.5);

  if (subtitle) {
    doc.setTextColor(165, 180, 252);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(subtitle, pageW - 12, 9.5, { align: 'right' });
  }

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(`Genere le ${dateStr}`, pageW - 12, subtitle ? 14.5 : 11.5, { align: 'right' });
};

const drawFooter = (
  doc: jsPDF,
  pageW: number,
  pageH: number,
  pageNum: number,
  totalPages: number,
  legendItems?: Array<{ label: string; rgb: [number, number, number]; isCircle?: boolean; badgeText?: string }>
) => {
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(12, pageH - 11, pageW - 12, pageH - 11);

  if (legendItems && legendItems.length > 0) {
    let lx = 12;
    const ly = pageH - 6.6;
    const maxLx = pageW - 42;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);

    for (const item of legendItems) {
      if (lx > maxLx) break;
      if (item.isCircle) {
        doc.setFillColor(item.rgb[0], item.rgb[1], item.rgb[2]);
        doc.circle(lx + 1.8, ly - 1.1, 1.8, 'F');
        if (item.badgeText) {
          doc.setTextColor(255, 255, 255);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(5.2);
          doc.text(item.badgeText, lx + 1.8, ly - 0.5, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.2);
        }
        doc.setTextColor(51, 65, 85);
        const txt = sanitizePdfText(item.label);
        doc.text(txt, lx + 5, ly);
        lx += 8 + doc.getTextWidth(txt);
      } else {
        const border = darkenRgb(item.rgb, 0.25);
        doc.setFillColor(item.rgb[0], item.rgb[1], item.rgb[2]);
        doc.setDrawColor(border[0], border[1], border[2]);
        doc.setLineWidth(0.25);
        doc.roundedRect(lx, ly - 2.3, 4.2, 2.4, 0.4, 0.4, 'FD');
        doc.setTextColor(51, 65, 85);
        const txt = sanitizePdfText(item.label);
        doc.text(txt, lx + 5.5, ly);
        lx += 9 + doc.getTextWidth(txt);
      }
    }
  } else {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('EXAMENSIM PRO - Document officiel de planification', 12, pageH - 6.5);
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`Page ${pageNum} / ${totalPages}`, pageW - 12, pageH - 6.5, { align: 'right' });
};

const drawStatPill = (
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  accentRgb: [number, number, number]
) => {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2, 2, 'FD');

  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.roundedRect(x, y, 1.8, h, 0.8, 0.8, 'F');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.text(label.toUpperCase(), x + 4.2, y + 4.1);

  doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(sanitizePdfText(value), x + 4.2, y + 9.6);
};

const drawRoomPage = (
  doc: jsPDF,
  allRooms: RoomLayout[],
  room: RoomLayout,
  dateStr: string,
  pageNum: number,
  totalPages: number,
  options: PdfExportOptions
) => {
  const session = options.sessionInfo || DEFAULT_SESSION_INFO;
  const groups = options.groups || [];
  const groupById = new Map(groups.map(g => [g.id, g]));
  const info = computeRoomNumbering(allRooms, room);
  const supervisors = computeSupervisorsCount(
    info.activeCount,
    session.supervisorRatio,
    session.minSupervisors
  );

  drawHeader(doc, LANDSCAPE_W, dateStr, buildSessionLine(session, options.proposalTitle));

  // Room title & stats strip
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5);
  doc.text(sanitizePdfText(room.name.toUpperCase()), 12, 32.5);

  // Optional group breakdown under room title
  if (info.groupCounts.size > 0 || info.pmrCount > 0) {
    const parts: string[] = [];
    info.groupCounts.forEach((cnt, gid) => {
      const g = groupById.get(gid);
      if (g) parts.push(`${g.name}: ${cnt}`);
    });
    if (info.pmrCount > 0) parts.push(`PMR: ${info.pmrCount}`);
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(sanitizePdfText(parts.join('  |  ')), 12, 37);
  }

  const rangeText =
    info.minNumber !== null && info.maxNumber !== null
      ? `#${info.minNumber} - #${info.maxNumber}`
      : 'Aucune';
  const pct = info.totalCount > 0 ? Math.round((info.activeCount / info.totalCount) * 100) : 0;

  const pillY = 24;
  const pillH = 12;
  const pillW = 35;
  const pillGap = 2.8;
  drawStatPill(doc, LANDSCAPE_W - 12 - pillW, pillY, pillW, pillH, 'Surveillants', `${supervisors} req.`, [217, 119, 6]);
  drawStatPill(doc, LANDSCAPE_W - 12 - pillW * 2 - pillGap, pillY, pillW, pillH, 'Plage', rangeText, [51, 65, 85]);
  drawStatPill(doc, LANDSCAPE_W - 12 - pillW * 3 - pillGap * 2, pillY, pillW, pillH, 'Capacite', `${info.totalCount} pl.`, [79, 70, 229]);
  drawStatPill(
    doc,
    LANDSCAPE_W - 12 - pillW * 4 - pillGap * 3,
    pillY,
    pillW,
    pillH,
    'Actives',
    `${info.activeCount} (${pct}%)`,
    [5, 150, 105]
  );

  // Main viewport container
  const areaX = 12;
  const areaY = 39.5;
  const areaW = LANDSCAPE_W - 24;
  const areaH = LANDSCAPE_H - 54.5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(areaX, areaY, areaW, areaH, 3.5, 3.5, 'FD');

  // Build legend for footer
  const legendItems: Array<{ label: string; rgb: [number, number, number]; isCircle?: boolean; badgeText?: string }> = [];
  if (info.groupCounts.size > 0) {
    info.groupCounts.forEach((cnt, gid) => {
      const g = groupById.get(gid);
      if (g) legendItems.push({ label: `${g.name} (${cnt})`, rgb: hexToRgb(g.color) });
    });
  } else {
    legendItems.push({ label: 'Place active', rgb: [16, 185, 129] });
  }
  legendItems.push({ label: 'Place libre', rgb: [226, 232, 240] });
  if (info.pmrCount > 0) {
    legendItems.push({ label: `PMR (${info.pmrCount})`, rgb: [2, 132, 199], isCircle: true, badgeText: 'P' });
  }
  legendItems.push({ label: "N° d'attribution", rgb: [79, 70, 229], isCircle: true, badgeText: '1' });

  if (info.blocks.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text('Aucune place configuree dans cette salle.', areaX + areaW / 2, areaY + areaH / 2, {
      align: 'center',
    });
    drawFooter(doc, LANDSCAPE_W, LANDSCAPE_H, pageNum, totalPages, legendItems);
    return;
  }

  // Compute optimal block packing (1 row vs 2 rows when >= 4 blocks) to maximize seat readability
  const ROW_LABEL_UNITS = 0.95;
  const COL_LABEL_UNITS = 0.62;
  const BLOCK_PAD_X_UNITS = 0.38;
  const BLOCK_PAD_Y_UNITS = 0.38;
  const BLOCK_TITLE_UNITS = 0.85;
  const BLOCK_GAP_UNITS = 0.55;

  const blockUnitDims = info.blocks.map(block => {
    const hasTitle = Boolean(block.title);
    const wUnits = BLOCK_PAD_X_UNITS * 2 + ROW_LABEL_UNITS + Math.max(block.cols, 1);
    const hUnits =
      BLOCK_PAD_Y_UNITS * 2 +
      (hasTitle ? BLOCK_TITLE_UNITS : 0) +
      COL_LABEL_UNITS +
      Math.max(block.rows.length, 1);
    return { wUnits, hUnits, hasTitle };
  });

  const innerPadX = 4;
  const innerPadY = 4;
  const usableW = areaW - innerPadX * 2;
  const usableH = areaH - innerPadY * 2;

  const evalRows = (rowsIndices: number[][]) => {
    const rowWidths = rowsIndices.map(
      row =>
        row.reduce((sum, idx) => sum + blockUnitDims[idx].wUnits, 0) +
        Math.max(row.length - 1, 0) * BLOCK_GAP_UNITS
    );
    const rowHeights = rowsIndices.map(row =>
      Math.max(...row.map(idx => blockUnitDims[idx].hUnits))
    );
    const totalW = Math.max(...rowWidths);
    const totalH =
      rowHeights.reduce((sum, h) => sum + h, 0) +
      Math.max(rowsIndices.length - 1, 0) * BLOCK_GAP_UNITS;
    const size = Math.min(usableW / totalW, usableH / totalH, 15.5);
    return { rowsIndices, rowWidths, rowHeights, totalW, totalH, size };
  };

  const singleRowIndices = [info.blocks.map((_, i) => i)];
  let bestLayout = evalRows(singleRowIndices);

  if (info.blocks.length >= 4) {
    const split = Math.ceil(info.blocks.length / 2);
    const twoRowIndices = [
      info.blocks.slice(0, split).map((_, i) => i),
      info.blocks.slice(split).map((_, i) => i + split),
    ];
    const candidate = evalRows(twoRowIndices);
    if (candidate.size > bestLayout.size) {
      bestLayout = candidate;
    }
  }

  const cellSize = bestLayout.size;
  const totalDrawH = bestLayout.totalH * cellSize;
  let rowCursorY = areaY + (areaH - totalDrawH) / 2;

  bestLayout.rowsIndices.forEach((rowIdxList, rowPos) => {
    const rowDrawW = bestLayout.rowWidths[rowPos] * cellSize;
    const rowDrawH = bestLayout.rowHeights[rowPos] * cellSize;
    let cursorX = areaX + (areaW - rowDrawW) / 2;

    rowIdxList.forEach(bIdx => {
      const block = info.blocks[bIdx];
      const dim = blockUnitDims[bIdx];
      const blockW = dim.wUnits * cellSize;
      const blockH = dim.hUnits * cellSize;
      const blockX = cursorX;
      const blockY = rowCursorY + (rowDrawH - blockH) / 2;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.35);
      doc.roundedRect(blockX, blockY, blockW, blockH, 2.5, 2.5, 'FD');

      const padX = BLOCK_PAD_X_UNITS * cellSize;
      const padY = BLOCK_PAD_Y_UNITS * cellSize;
      let gridTopY = blockY + padY;

      if (block.title) {
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(6.5, Math.min(9.5, cellSize * 0.78)));
        doc.text(sanitizePdfText(block.title.toUpperCase()), blockX + blockW / 2, gridTopY + cellSize * 0.52, {
          align: 'center',
        });
        gridTopY += BLOCK_TITLE_UNITS * cellSize;
      }

      const rowLabelW = ROW_LABEL_UNITS * cellSize;
      const colLabelH = COL_LABEL_UNITS * cellSize;
      const dividerX = blockX + padX + rowLabelW - cellSize * 0.14;
      const seatsStartX = blockX + padX + rowLabelW;
      const colHeaderY = gridTopY;
      gridTopY += colLabelH;
      const dividerY = gridTopY - cellSize * 0.1;

      // Subtle dividers for row & column headers
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(dividerX, colHeaderY, dividerX, gridTopY + block.rows.length * cellSize);
      doc.line(
        blockX + padX,
        dividerY,
        seatsStartX + Math.max(block.cols, 1) * cellSize,
        dividerY
      );

      const headerFontSize = Math.max(4.8, Math.min(7.8, cellSize * 0.58));
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(headerFontSize);

      // Column labels (C1, C2...)
      for (let c = 0; c < Math.max(block.cols, 1); c++) {
        const cx = seatsStartX + c * cellSize + cellSize / 2;
        doc.text(`C${c + 1}`, cx, colHeaderY + colLabelH * 0.65, { align: 'center' });
      }

      // Row labels (R1, R2...)
      const rowIndexMap = new Map<number, number>(block.rows.map((r, idx) => [r, idx]));
      block.rows.forEach((r, rIdx) => {
        const cy = gridTopY + rIdx * cellSize + cellSize * 0.56;
        doc.text(`R${r + 1}`, dividerX - cellSize * 0.16, cy, { align: 'right' });
      });

      const deskW = cellSize * 0.68;
      const deskH = cellSize * 0.34;
      const chairW = cellSize * 0.42;
      const chairH = cellSize * 0.18;
      const badgeR = Math.max(1.5, Math.min(2.6, cellSize * 0.24));

      block.seats.forEach(seat => {
        const rIdx = rowIndexMap.get(seat.row) ?? 0;
        const cellX = seatsStartX + seat.col * cellSize;
        const cellY = gridTopY + rIdx * cellSize;
        const centerX = cellX + cellSize / 2;
        const deskX = centerX - deskW / 2;
        const deskY = cellY + cellSize * 0.28;
        const chairX = centerX - chairW / 2;
        const chairY = deskY + deskH + cellSize * 0.05;

        if (seat.isActive) {
          const seatGroup = seat.groupId ? groupById.get(seat.groupId) : undefined;
          const baseRgb: [number, number, number] = seatGroup ? hexToRgb(seatGroup.color) : [16, 185, 129];
          const borderRgb = darkenRgb(baseRgb, 0.25);
          const lightRgb = lightenRgb(baseRgb, 0.72);

          doc.setFillColor(baseRgb[0], baseRgb[1], baseRgb[2]);
          doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
          doc.setLineWidth(0.22);
          doc.roundedRect(deskX, deskY, deskW, deskH, 0.35, 0.35, 'FD');

          doc.setFillColor(lightRgb[0], lightRgb[1], lightRgb[2]);
          doc.setDrawColor(baseRgb[0], baseRgb[1], baseRgb[2]);
          doc.roundedRect(chairX, chairY, chairW, chairH, 0.25, 0.25, 'FD');

          // Number badge (top-left)
          const num = info.seatNumbers.get(seat.id);
          if (num !== undefined) {
            const numStr = String(num);
            const badgeW = numStr.length >= 3 ? badgeR * 2.55 : badgeR * 2.05;
            const badgeH = badgeR * 1.65;
            const badgeX = deskX - badgeW * 0.22;
            const badgeY = deskY - badgeH * 0.58;

            doc.setFillColor(79, 70, 229);
            doc.roundedRect(badgeX, badgeY, badgeW, badgeH, badgeH / 2, badgeH / 2, 'F');

            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            const numFont = Math.max(4.4, Math.min(6.4, badgeH * 1.9));
            doc.setFontSize(numFont);
            doc.text(numStr, badgeX + badgeW / 2, badgeY + badgeH * 0.72, { align: 'center' });
          }

          // PMR badge (top-right)
          if (seat.isPmr) {
            const pmrR = Math.max(1.2, badgeR * 0.72);
            const pmrX = deskX + deskW + pmrR * 0.1;
            const pmrY = deskY - pmrR * 0.1;
            doc.setFillColor(2, 132, 199);
            doc.circle(pmrX, pmrY, pmrR, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(Math.max(4, pmrR * 2.3));
            doc.text('P', pmrX, pmrY + pmrR * 0.38, { align: 'center' });
          }
        } else {
          doc.setFillColor(226, 232, 240);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(0.2);
          doc.roundedRect(deskX, deskY, deskW, deskH, 0.35, 0.35, 'FD');

          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(148, 163, 184);
          doc.roundedRect(chairX, chairY, chairW, chairH, 0.25, 0.25, 'FD');
        }
      });

      cursorX += blockW + BLOCK_GAP_UNITS * cellSize;
    });

    rowCursorY += rowDrawH + BLOCK_GAP_UNITS * cellSize;
  });

  drawFooter(doc, LANDSCAPE_W, LANDSCAPE_H, pageNum, totalPages, legendItems);
};

const drawSummaryPage = (
  doc: jsPDF,
  rooms: RoomLayout[],
  includedRooms: RoomLayout[],
  dateStr: string,
  totalPages: number,
  options: PdfExportOptions
) => {
  const session = options.sessionInfo || DEFAULT_SESSION_INFO;
  const groups = options.groups || [];
  drawHeader(doc, LANDSCAPE_W, dateStr, buildSessionLine(session, options.proposalTitle) || 'Rapport complet');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('RECAPITULATIF GLOBAL DES SALLES', 12, 32.5);

  const roomInfos = rooms.map(room => {
    const info = computeRoomNumbering(rooms, room);
    const supervisors = computeSupervisorsCount(
      info.activeCount,
      session.supervisorRatio,
      session.minSupervisors
    );
    return { room, info, supervisors };
  });

  const totalActive = roomInfos.reduce((s, r) => s + r.info.activeCount, 0);
  const totalPossible = roomInfos.reduce((s, r) => s + r.info.totalCount, 0);
  const totalSupervisors = roomInfos.reduce((s, r) => s + r.supervisors, 0);
  const activeRoomsCount = roomInfos.filter(r => r.info.activeCount > 0).length;
  const globalPct = totalPossible > 0 ? Math.round((totalActive / totalPossible) * 100) : 0;

  // 4 KPI Cards
  const kpiY = 38;
  const kpiH = 16;
  const kpiGap = 6;
  const kpiW = (LANDSCAPE_W - 24 - kpiGap * 3) / 4;

  const drawKpi = (idx: number, label: string, val: string, sub: string, rgb: [number, number, number]) => {
    const x = 12 + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, kpiY, kpiW, kpiH, 2.5, 2.5, 'FD');
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.roundedRect(x, kpiY, 2.2, kpiH, 1, 1, 'F');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(label.toUpperCase(), x + 6, kpiY + 5);

    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text(sanitizePdfText(val), x + 6, kpiY + 12.2);

    if (sub) {
      doc.setTextColor(100, 116, 139);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.text(sanitizePdfText(sub), x + kpiW - 4, kpiY + 12, { align: 'right' });
    }
  };

  const targetDiff = session.targetStudents > 0 ? totalActive - session.targetStudents : null;
  const targetSub =
    targetDiff !== null
      ? `Cible ${session.targetStudents} (${targetDiff >= 0 ? `+${targetDiff}` : targetDiff})`
      : `${globalPct}% occupe`;

  drawKpi(0, 'Places actives', String(totalActive), targetSub, [5, 150, 105]);
  drawKpi(1, 'Capacite maximale', String(totalPossible), `${activeRoomsCount} / ${rooms.length} salles`, [79, 70, 229]);
  drawKpi(
    2,
    'Surveillants requis',
    String(totalSupervisors),
    `1/${session.supervisorRatio} (min ${session.minSupervisors})`,
    [217, 119, 6]
  );

  // Compute global group summary for 4th KPI or PMR count
  const globalGroupTotals = new Map<string, number>();
  let totalPmr = 0;
  roomInfos.forEach(({ info }) => {
    totalPmr += info.pmrCount;
    info.groupCounts.forEach((cnt, gid) => {
      globalGroupTotals.set(gid, (globalGroupTotals.get(gid) || 0) + cnt);
    });
  });

  if (globalGroupTotals.size > 0) {
    drawKpi(3, 'Promotions / Groupes', `${globalGroupTotals.size} actifs`, totalPmr > 0 ? `${totalPmr} PMR` : 'Repartis', [15, 23, 42]);
  } else {
    drawKpi(3, "Taux d'occupation", `${globalPct}%`, totalPmr > 0 ? `${totalPmr} PMR` : 'Global', [51, 65, 85]);
  }

  // Table
  const tableX = 12;
  const tableY = 61;
  const tableW = LANDSCAPE_W - 24;
  const headerH = 10;
  const availableRowsH = LANDSCAPE_H - 102;
  const rowH = Math.max(6.8, Math.min(10.5, availableRowsH / Math.max(roomInfos.length, 1)));
  const rowTextOffset = rowH * 0.65;
  const rowFontSize = rowH < 8 ? 7.5 : 9;

  const cols = [
    { label: 'SALLE', x: tableX + 5, align: 'left' as const },
    { label: 'BLOCS', x: tableX + 95, align: 'center' as const },
    { label: 'ACTIVES', x: tableX + 128, align: 'center' as const },
    { label: 'CAPACITE', x: tableX + 162, align: 'center' as const },
    { label: 'PLAGE NUMEROS', x: tableX + 202, align: 'center' as const },
    { label: 'SURVEILLANTS', x: tableX + 240, align: 'center' as const },
    { label: 'OCCUP.', x: tableX + tableW - 5, align: 'right' as const },
  ];

  doc.setFillColor(30, 41, 59);
  doc.roundedRect(tableX, tableY, tableW, headerH, 2, 2, 'F');
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  cols.forEach(c => {
    doc.text(c.label, c.x, tableY + 6.4, { align: c.align });
  });

  let curY = tableY + headerH;

  roomInfos.forEach(({ room, info, supervisors }, idx) => {
    doc.setFillColor(idx % 2 === 1 ? 248 : 255, idx % 2 === 1 ? 250 : 255, idx % 2 === 1 ? 252 : 255);
    doc.rect(tableX, curY, tableW, rowH, 'F');

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(tableX, curY + rowH, tableX + tableW, curY + rowH);

    const pct = info.totalCount > 0 ? Math.round((info.activeCount / info.totalCount) * 100) : 0;
    const range =
      info.minNumber !== null && info.maxNumber !== null
        ? `#${info.minNumber} - #${info.maxNumber}`
        : '-';

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rowFontSize);
    doc.text(sanitizePdfText(room.name), cols[0].x, curY + rowTextOffset);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.text(String(info.blocks.length), cols[1].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(
      info.activeCount > 0 ? 5 : 148,
      info.activeCount > 0 ? 150 : 163,
      info.activeCount > 0 ? 105 : 184
    );
    doc.setFont('helvetica', 'bold');
    doc.text(String(info.activeCount), cols[2].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.text(String(info.totalCount), cols[3].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(79, 70, 229);
    doc.setFont('helvetica', 'bold');
    doc.text(range, cols[4].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(supervisors > 0 ? 217 : 148, supervisors > 0 ? 119 : 163, supervisors > 0 ? 6 : 184);
    doc.setFont('helvetica', 'bold');
    doc.text(String(supervisors), cols[5].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.text(`${pct}%`, cols[6].x, curY + rowTextOffset, { align: 'right' });

    curY += rowH;
  });

  // Total Footer Row
  const footerRowH = 10;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(165, 180, 252);
  doc.setLineWidth(0.35);
  doc.roundedRect(tableX, curY + 1, tableW, footerRowH, 1.5, 1.5, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text('TOTAL GENERAL', cols[0].x, curY + 7.4);
  doc.setTextColor(5, 150, 105);
  doc.text(String(totalActive), cols[2].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(79, 70, 229);
  doc.text(String(totalPossible), cols[3].x, curY + 7.4, { align: 'center' });
  doc.text(totalActive > 0 ? `#1 - #${totalActive}` : '-', cols[4].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(217, 119, 6);
  doc.text(String(totalSupervisors), cols[5].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(15, 23, 42);
  doc.text(`${globalPct}%`, cols[6].x, curY + 7.4, { align: 'right' });

  // Group breakdown bar if groups are used
  let noteY = curY + footerRowH + 7;
  if (globalGroupTotals.size > 0) {
    const groupParts: string[] = [];
    groups.forEach(g => {
      const cnt = globalGroupTotals.get(g.id);
      if (cnt) groupParts.push(`${g.name} : ${cnt} places`);
    });
    if (groupParts.length > 0) {
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(sanitizePdfText(`Repartition par groupe : ${groupParts.join('  |  ')}`), tableX, noteY, {
        maxWidth: tableW,
      });
      noteY += 5.5;
    }
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.8);
  const includedNames = includedRooms.map(r => r.name).join(', ');
  doc.text(
    sanitizePdfText(
      `Plans detailles inclus (${includedRooms.length} salle${includedRooms.length > 1 ? 's' : ''}) : ${includedNames}`
    ),
    tableX,
    Math.min(noteY, LANDSCAPE_H - 15),
    { maxWidth: tableW }
  );

  drawFooter(doc, LANDSCAPE_W, LANDSCAPE_H, 1, totalPages);
};

export const exportRoomToPdf = (
  allRooms: RoomLayout[],
  room: RoomLayout,
  options: PdfExportOptions = {}
) => {
  const now = new Date();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  drawRoomPage(doc, allRooms, room, formatDateLabel(now), 1, 1, options);

  const fileName = `plan-${slugifyFilename(room.name)}-${formatDateFile(now)}.pdf`;
  doc.save(fileName);
};

export const exportAllRoomsToPdf = (rooms: RoomLayout[], options: PdfExportOptions = {}) => {
  const now = new Date();
  const dateStr = formatDateLabel(now);

  const activeRooms = rooms.filter(r => r.seats.some(s => s.isActive && !s.isHidden));
  const includedRooms = activeRooms.length > 0 ? activeRooms : rooms;
  const totalPages = 1 + includedRooms.length;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  drawSummaryPage(doc, rooms, includedRooms, dateStr, totalPages, options);

  includedRooms.forEach((room, idx) => {
    doc.addPage('a4', 'landscape');
    drawRoomPage(doc, rooms, room, dateStr, idx + 2, totalPages, options);
  });

  const baseTitle = options.sessionInfo?.title?.trim() || options.proposalTitle?.trim() || 'planning-complet';
  const fileName = `examensim-${slugifyFilename(baseTitle)}-${formatDateFile(now)}.pdf`;
  doc.save(fileName);
};

export const exportAttendanceSheetsToPdf = (
  rooms: RoomLayout[],
  assignments: Record<string, Student>,
  options: PdfExportOptions = {}
) => {
  const now = new Date();
  const dateStr = formatDateLabel(now);
  const session = options.sessionInfo || DEFAULT_SESSION_INFO;
  const groups = options.groups || [];
  const groupById = new Map(groups.map(g => [g.id, g]));

  const activeRooms = rooms.filter(r => r.seats.some(s => s.isActive && !s.isHidden));
  if (activeRooms.length === 0) {
    throw new Error('Aucune place active pour generer une feuille d emargement.');
  }

  interface SheetRow {
    seatNum: number;
    position: string;
    code: string;
    fullName: string;
    group: string;
    isPmr: boolean;
  }

  const ROWS_PER_PAGE = 26;
  const roomPages: Array<{
    room: RoomLayout;
    activeCount: number;
    supervisors: number;
    rows: SheetRow[];
    partIdx: number;
    partTotal: number;
  }> = [];

  for (const room of activeRooms) {
    const info = computeRoomNumbering(rooms, room);
    const supervisors = computeSupervisorsCount(
      info.activeCount,
      session.supervisorRatio,
      session.minSupervisors
    );
    const allRows: SheetRow[] = [];

    info.blocks.forEach((block, bIdx) => {
      const bLabel = block.title || (info.blocks.length > 1 ? `B${bIdx + 1}` : '');
      block.seats.forEach(seat => {
        if (!seat.isActive) return;
        const num = info.seatNumbers.get(seat.id) ?? 0;
        const stu = assignments[seat.id];
        const seatGrp = seat.groupId ? groupById.get(seat.groupId)?.name : '';
        const pos = bLabel ? `${bLabel} · R${seat.row + 1}-C${seat.col + 1}` : `R${seat.row + 1}-C${seat.col + 1}`;
        allRows.push({
          seatNum: num,
          position: pos,
          code: stu?.code || '',
          fullName: stu ? `${stu.lastName.toUpperCase()} ${stu.firstName}`.trim() : '',
          group: stu?.group || seatGrp || '',
          isPmr: Boolean(seat.isPmr),
        });
      });
    });

    const partTotal = Math.max(1, Math.ceil(allRows.length / ROWS_PER_PAGE));
    for (let p = 0; p < partTotal; p++) {
      roomPages.push({
        room,
        activeCount: info.activeCount,
        supervisors,
        rows: allRows.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE),
        partIdx: p + 1,
        partTotal,
      });
    }
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const totalPages = roomPages.length;
  const subtitle = buildSessionLine(session, options.proposalTitle) || "Feuille d'emargement";

  roomPages.forEach((entry, pageIdx) => {
    if (pageIdx > 0) doc.addPage('a4', 'portrait');

    drawHeader(doc, PORTRAIT_W, dateStr, subtitle);

    // Room info bar
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    const partSuffix = entry.partTotal > 1 ? ` (${entry.partIdx}/${entry.partTotal})` : '';
    doc.text(sanitizePdfText(`EMARGEMENT - ${entry.room.name.toUpperCase()}${partSuffix}`), 12, 30);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      `Candidats : ${entry.activeCount}   |   Surveillants requis : ${entry.supervisors}   |   Presents : ______   |   Absents : ______`,
      12,
      36
    );

    // Attendance table
    const tableX = 12;
    const tableY = 41;
    const tableW = PORTRAIT_W - 24; // 186mm
    const headerH = 8.5;
    const rowH = 8.6;

    const colDefs = [
      { label: 'N°', x: tableX, w: 14, align: 'center' as const },
      { label: 'POSITION', x: tableX + 14, w: 30, align: 'left' as const },
      { label: 'CODE / CNE', x: tableX + 44, w: 28, align: 'left' as const },
      { label: 'NOM & PRENOM', x: tableX + 72, w: 56, align: 'left' as const },
      { label: 'GROUPE', x: tableX + 128, w: 22, align: 'center' as const },
      { label: 'SIGNATURE', x: tableX + 150, w: 36, align: 'center' as const },
    ];

    doc.setFillColor(30, 41, 59);
    doc.roundedRect(tableX, tableY, tableW, headerH, 1.5, 1.5, 'F');
    doc.setTextColor(248, 250, 252);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    colDefs.forEach(c => {
      const tx = c.align === 'center' ? c.x + c.w / 2 : c.x + 2.5;
      doc.text(c.label, tx, tableY + 5.5, { align: c.align });
    });

    let curY = tableY + headerH;
    entry.rows.forEach((row, rIdx) => {
      doc.setFillColor(rIdx % 2 === 1 ? 248 : 255, rIdx % 2 === 1 ? 250 : 255, rIdx % 2 === 1 ? 252 : 255);
      doc.rect(tableX, curY, tableW, rowH, 'F');

      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.22);
      doc.rect(tableX, curY, tableW, rowH, 'S');

      // Vertical column dividers
      colDefs.slice(1).forEach(c => {
        doc.line(c.x, curY, c.x, curY + rowH);
      });

      const ty = curY + 5.7;

      // Seat number
      doc.setTextColor(79, 70, 229);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(`#${row.seatNum}`, colDefs[0].x + colDefs[0].w / 2, ty, { align: 'center' });

      // Position
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.text(sanitizePdfText(row.isPmr ? `${row.position} [PMR]` : row.position), colDefs[1].x + 2, ty);

      // Code
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(sanitizePdfText(row.code), colDefs[2].x + 2, ty);

      // Name
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(sanitizePdfText(row.fullName.slice(0, 30)), colDefs[3].x + 2, ty);

      // Group
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.text(sanitizePdfText(row.group.slice(0, 12)), colDefs[4].x + colDefs[4].w / 2, ty, { align: 'center' });

      curY += rowH;
    });

    // Supervisor signature box at bottom of room's last page
    if (entry.partIdx === entry.partTotal) {
      const sigY = Math.min(curY + 6, PORTRAIT_H - 28);
      doc.setDrawColor(148, 163, 184);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(tableX, sigY, tableW, 13, 1.5, 1.5, 'FD');
      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('Noms & Signatures des Surveillants :', tableX + 3, sigY + 4.8);
      doc.setFont('helvetica', 'normal');
      doc.text('Observations / Incidents :', tableX + tableW / 2 + 3, sigY + 4.8);
      doc.line(tableX + tableW / 2, sigY, tableX + tableW / 2, sigY + 13);
    }

    drawFooter(doc, PORTRAIT_W, PORTRAIT_H, pageIdx + 1, totalPages);
  });

  const baseTitle = session.title?.trim() || options.proposalTitle?.trim() || 'emargement';
  doc.save(`emargement-${slugifyFilename(baseTitle)}-${formatDateFile(now)}.pdf`);
};
