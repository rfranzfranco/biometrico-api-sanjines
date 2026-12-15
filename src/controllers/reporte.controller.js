// Controlador de planillas mensuales oficiales DDE Oruro (21 columnas, SIE 81230110) con exportación Excel y PDF.
const fs = require('node:fs')
const path = require('node:path')
const ExcelJS = require('exceljs')
const PDFDocument = require('pdfkit')
const Reporte = require('../models/Reporte')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')
const { parsePositiveInt, validarFechaISO } = require('../utils/commonUtils')

const ReporteController = {}

const TIPOS_VALIDOS = new Set(['Todos', 'Docente', 'Administrativo'])

function parsePeriodo(query) {
  const hoy = Reporte.obtenerFechaHoyBolivia()
  const [anioHoy, mesHoy] = hoy.split('-').map(Number)

  const mes = query.mes !== undefined && query.mes !== '' ? Number(query.mes) : mesHoy
  const gestion =
    query.gestion !== undefined && query.gestion !== '' ? Number(query.gestion) : anioHoy

  if (!Number.isInteger(mes) || mes < 1 || mes > 12) {
    throw new AppError('El parámetro "mes" debe ser un entero entre 1 y 12.', 400)
  }
  if (!Number.isInteger(gestion) || gestion < 2020 || gestion > 2100) {
    throw new AppError('El parámetro "gestion" debe ser un año entre 2020 y 2100.', 400)
  }

  return { mes, gestion, nombreMes: Reporte.NOMBRES_MES[mes] }
}

function parseTipo(rawTipo) {
  if (!rawTipo) return 'Todos'
  const norm = String(rawTipo).trim()
  for (const valido of TIPOS_VALIDOS) {
    if (valido.toLowerCase() === norm.toLowerCase()) return valido
  }
  throw new AppError(
    'El parámetro "tipo" debe ser "Todos", "Docente" o "Administrativo".',
    400,
  )
}

function formatearFechaEmisionBolivia(fechaISO) {
  const [y, m, d] = fechaISO.split('-').map(Number)
  const mesNombre = (Reporte.NOMBRES_MES[m] || '').toUpperCase()
  return `${String(d).padStart(2, '0')} DE ${mesNombre} DE ${y}`
}

function buscarImagenInstitucional(nombreArchivo) {
  const ruta = path.resolve(__dirname, '../../assets', nombreArchivo)
  return fs.existsSync(ruta) ? ruta : null
}

function calcularTotalesPlanilla(items) {
  const sumaHorasPagadas = items.reduce((acc, x) => acc + (x.horas_pagadas ?? 0), 0)
  const sumaHorasTrabajadas = items.reduce((acc, x) => acc + (x.horas_trabajadas ?? 0), 0)
  const totalFaltas = items.reduce((acc, x) => acc + x.descuento_falta, 0)
  const totalAtrasos = items.reduce((acc, x) => acc + x.atrasos, 0)
  const totalMinutosAtraso = items.reduce((acc, x) => acc + x.minutos_atraso_total, 0)
  const totalDiasJustificados = items.reduce((acc, x) => acc + x.licencias_autorizadas, 0)
  const promedioAsistencia =
    items.length > 0
      ? Number(
          (
            items.reduce((acc, x) => acc + x.porcentaje_asistencia, 0) / items.length
          ).toFixed(1),
        )
      : 0

  return {
    total_funcionarios: items.length,
    suma_horas_pagadas: sumaHorasPagadas,
    suma_horas_trabajadas: sumaHorasTrabajadas,
    total_faltas: totalFaltas,
    total_atrasos: totalAtrasos,
    total_minutos_atraso: totalMinutosAtraso,
    total_dias_justificados: totalDiasJustificados,
    promedio_asistencia: promedioAsistencia,
  }
}

ReporteController.getPlanilla = async (req, res, next) => {
  try {
    const { mes, gestion, nombreMes } = parsePeriodo(req.query)
    const tipo = parseTipo(req.query.tipo)

    const { inicioMes, finMes, diasHabilesMes, items } = await Reporte.generarPlanillaMensual({
      gestion,
      mes,
      tipo,
    })

    const totales = calcularTotalesPlanilla(items)

    return res.status(200).json({
      ok: true,
      metadatos: {
        ...Reporte.METADATOS_INSTITUCIONALES,
        mes,
        nombre_mes: nombreMes,
        gestion,
        tipo,
        inicio_mes: inicioMes,
        fin_mes: finMes,
        dias_habiles_mes: diasHabilesMes,
        fecha_emision: Reporte.obtenerFechaHoyBolivia(),
      },
      totales,
      data: items,
    })
  } catch (err) {
    return next(err)
  }
}

ReporteController.exportarPlanillaExcel = async (req, res, next) => {
  try {
    const { mes, gestion, nombreMes } = parsePeriodo(req.query)
    const tipo = parseTipo(req.query.tipo)

    const { items } = await Reporte.generarPlanillaMensual({ gestion, mes, tipo })
    const meta = Reporte.METADATOS_INSTITUCIONALES

    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'BioCheck Sanjines'
    workbook.created = new Date()

    const ws = workbook.addWorksheet('Planilla Asistencia Mensual', {
      pageSetup: {
        orientation: 'landscape',
        paperSize: 14, // Folio / Oficio boliviano (8.5 x 13 pulg)
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        horizontalCentered: true,
        margins: {
          left: 8.0 / 25.4,
          right: 8.0 / 25.4,
          top: 6.0 / 25.4,
          bottom: 6.0 / 25.4,
          header: 0,
          footer: 0,
        },
      },
    })

    // Logos institucionales opcionales (si existen en disco)
    const rutaEscudo = buscarImagenInstitucional('escudo_circular_bolivia.png')
    if (rutaEscudo) {
      const imgEscudoId = workbook.addImage({ filename: rutaEscudo, extension: 'png' })
      ws.addImage(imgEscudoId, { tl: { col: 0.1, row: 0.1 }, ext: { width: 44, height: 44 } })
    }
    const rutaDistrital = buscarImagenInstitucional('direccion_distrital_edu_oruro.png')
    if (rutaDistrital) {
      const imgDistId = workbook.addImage({ filename: rutaDistrital, extension: 'png' })
      ws.addImage(imgDistId, { tl: { col: 19.8, row: 0.1 }, ext: { width: 105, height: 44 } })
    }

    // 1. Encabezado oficial DDE Oruro (Filas 1 a 5)
    ws.mergeCells('C1:R1')
    ws.getCell('C1').value =
      'PLANILLA DE ASISTENCIA MENSUAL DEL PERSONAL DOCENTE Y ADMINISTRATIVO DE UNIDAD o CENTRO EDUCATIVA/O'
    ws.getCell('C1').font = { name: 'Arial', size: 11, bold: true }
    ws.getCell('C1').alignment = { horizontal: 'center', vertical: 'middle' }

    ws.mergeCells('H2:N2')
    ws.getCell('H2').value = `MES :   ${nombreMes.toUpperCase()}                 AÑO :   ${gestion}`
    ws.getCell('H2').font = { name: 'Arial', size: 9.5, bold: true }
    ws.getCell('H2').alignment = { horizontal: 'center', vertical: 'middle' }

    const metaFont = { name: 'Arial', size: 8.5, bold: true }
    ws.mergeCells('C3:G3')
    ws.getCell('C3').value = `DEPARTAMENTO :  ${meta.departamento}          PROVINCIA :  ${meta.provincia}`
    ws.mergeCells('H3:L3')
    ws.getCell('H3').value = `SECCIÓN MUNICIPAL : ${meta.seccion_municipal}     DISTRITO : ${meta.distrito}`
    ws.mergeCells('M3:P3')
    ws.getCell('M3').value = `LOCALIDAD :  ${meta.localidad}`

    ws.mergeCells('A4:G4')
    ws.getCell('A4').value = `NOMBRE DE UNIDAD EDUCATIVA :  ${meta.unidad_educativa}`
    ws.mergeCells('H4:L4')
    ws.getCell('H4').value = `NUCLEO/RED :  ${meta.nucleo_red}`
    ws.mergeCells('M4:P4')
    ws.getCell('M4').value = `TURNO :  ${meta.turno}`

    ws.mergeCells('A5:G5')
    ws.getCell('A5').value = `DIRECCIÓN DE LA UNIDAD EDUCATIVA :  ${meta.direccion}`
    ws.mergeCells('H5:L5')
    ws.getCell('H5').value = `TELÉFONO UE :  ${meta.telefono}`
    ws.mergeCells('M5:P5')
    ws.getCell('M5').value = `ZONA :  ${meta.zona}`

    for (const ref of ['C3', 'H3', 'M3', 'A4', 'H4', 'M4', 'A5', 'H5', 'M5']) {
      ws.getCell(ref).font = metaFont
    }

    // Codigo SIE oficial (81230110)
    ws.getCell(4, 20).value = 'CÓDIGO'
    ws.getCell(4, 20).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(4, 20).alignment = { horizontal: 'right', vertical: 'middle' }
    ws.getCell(5, 20).value = 'SIE'
    ws.getCell(5, 20).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(5, 20).alignment = { horizontal: 'right', vertical: 'middle' }

    ws.mergeCells(4, 21, 5, 21)
    ws.getCell(4, 21).value = meta.sie
    ws.getCell(4, 21).font = { name: 'Arial', size: 14, bold: true }
    ws.getCell(4, 21).alignment = { horizontal: 'right', vertical: 'middle' }

    // 2. Encabezados oficiales de las 21 columnas (Filas 7 y 8)
    const thinBorder = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    }
    const headerFill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEFEFEF' },
    }

    const headersCol = [
      'N.°',
      'SERVICIO',
      'ITEM',
      'C.I.',
      'APELLIDO\nPATERNO',
      'APELLIDO\nMATERNO',
      'NOMBRES',
      'COD.\nCARGO',
      'FORMACIÓN',
      'CATEG.',
      'AÑOS DE\nSERVICIO',
      'ESPECIALIDAD',
      'NIVEL',
      'ASIGNATURA(S) QUE REGENTA /\nGRADO / PARALELO',
      'HORAS\nPAGAD.',
      'HORAS\nTRAB.',
      'DÍAS\nTRAB.',
    ]

    for (let col = 1; col <= 17; col += 1) {
      ws.mergeCells(7, col, 8, col)
      const cell = ws.getCell(7, col)
      cell.value = headersCol[col - 1]
      cell.font = { name: 'Arial', size: 8, bold: true }
      cell.fill = headerFill
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    }

    ws.mergeCells('R7:T7')
    const cellDesc = ws.getCell('R7')
    cellDesc.value = 'DESCUENTOS'
    cellDesc.font = { name: 'Arial', size: 8, bold: true }
    cellDesc.fill = headerFill
    cellDesc.alignment = { horizontal: 'center', vertical: 'middle' }

    const subDesc = ['FALTA', 'PARO O\nHUELGA', 'OTROS']
    for (let i = 0; i < 3; i += 1) {
      const c = ws.getCell(8, 18 + i)
      c.value = subDesc[i]
      c.font = { name: 'Arial', size: 8, bold: true }
      c.fill = headerFill
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    }

    ws.mergeCells(7, 21, 8, 21)
    const cellObs = ws.getCell(7, 21)
    cellObs.value = 'OBSERVACIONES'
    cellObs.font = { name: 'Arial', size: 8, bold: true }
    cellObs.fill = headerFill
    cellObs.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }

    for (let r = 7; r <= 8; r += 1) {
      for (let c = 1; c <= 21; c += 1) {
        ws.getCell(r, c).border = thinBorder
      }
    }
    ws.getRow(7).height = 16
    ws.getRow(8).height = 20

    // 3. Filas de datos (al menos 35 filas en grilla oficial)
    const startRow = 9
    const totalFilasGrilla = Math.max(items.length, 35)
    const endRow = startRow + totalFilasGrilla - 1

    const leftCols = new Set([5, 6, 7, 12, 14, 21])

    for (let i = 0; i < totalFilasGrilla; i += 1) {
      const rIdx = startRow + i
      const row = ws.getRow(rIdx)
      row.height = 13.5

      const item = items[i] || null
      if (item) {
        row.getCell(1).value = item.numero_correlativo
        row.getCell(2).value = item.servicio
        row.getCell(3).value = item.item !== null ? item.item : '-'
        row.getCell(4).value = item.ci
        row.getCell(5).value = item.apellido_paterno
        row.getCell(6).value = item.apellido_materno
        row.getCell(7).value = item.nombres
        row.getCell(8).value = item.cod_cargo
        row.getCell(9).value = item.formacion_abreviada
        row.getCell(10).value = item.categoria
        row.getCell(11).value = item.anos_servicio
        row.getCell(12).value = item.especialidad
        row.getCell(13).value = item.nivel
        row.getCell(14).value = item.asignatura_grado
        if (item.horas_pagadas !== null) row.getCell(15).value = item.horas_pagadas
        if (item.horas_trabajadas !== null) row.getCell(16).value = item.horas_trabajadas
        row.getCell(17).value = item.dias_trabajados
        if (item.descuento_falta > 0) row.getCell(18).value = item.descuento_falta
        if (item.descuento_paro > 0) row.getCell(19).value = item.descuento_paro
        if (item.descuento_otros > 0) row.getCell(20).value = item.descuento_otros
        row.getCell(21).value = item.observaciones_reporte
      }

      for (let c = 1; c <= 21; c += 1) {
        const cell = row.getCell(c)
        cell.font = { name: 'Arial', size: 7.5, bold: c === 1 && Boolean(item) }
        cell.border = thinBorder
        cell.alignment = {
          horizontal: leftCols.has(c) ? 'left' : 'center',
          vertical: 'middle',
          shrinkToFit: c === 21,
        }
      }
    }

    // 4. Fila de Totales y Declaracion Jurada
    const totRow = endRow + 1
    ws.getRow(totRow).height = 20

    ws.mergeCells(totRow, 1, totRow, 7)
    ws.getCell(totRow, 1).value =
      'El presente documento es una Declaración Jurada la veracidad de la información llenada en el formulario.'
    ws.getCell(totRow, 1).font = { name: 'Arial', size: 8 }
    ws.getCell(totRow, 1).alignment = { horizontal: 'left', vertical: 'middle' }

    const fechaEmisionTxt = formatearFechaEmisionBolivia(Reporte.obtenerFechaHoyBolivia())
    ws.mergeCells(totRow, 8, totRow, 13)
    ws.getCell(totRow, 8).value = `LUGAR: ORURO, ${fechaEmisionTxt}`
    ws.getCell(totRow, 8).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(totRow, 8).alignment = { horizontal: 'center', vertical: 'middle' }

    ws.getCell(totRow, 14).value = 'TOTAL HORAS'
    ws.getCell(totRow, 14).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(totRow, 14).alignment = { horizontal: 'right', vertical: 'middle' }

    const totales = calcularTotalesPlanilla(items)
    ws.getCell(totRow, 15).value = {
      formula: `SUM(O${startRow}:O${endRow})`,
      result: totales.suma_horas_pagadas,
    }
    ws.getCell(totRow, 15).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(totRow, 15).alignment = { horizontal: 'center', vertical: 'middle' }

    ws.getCell(totRow, 16).value = {
      formula: `SUM(P${startRow}:P${endRow})`,
      result: totales.suma_horas_trabajadas,
    }
    ws.getCell(totRow, 16).font = { name: 'Arial', size: 8, bold: true }
    ws.getCell(totRow, 16).alignment = { horizontal: 'center', vertical: 'middle' }

    for (let c = 14; c <= 21; c += 1) {
      ws.getCell(totRow, c).border = thinBorder
    }

    // Anchos de las 21 columnas calibrados al formato Oficio oficial
    const widths = [
      4.5, 8.0, 7.0, 9.5, 12.0, 12.0, 15.0, 7.5, 12.0, 6.5, 8.0, 15.0, 8.5, 25.0, 7.5, 7.5, 7.0,
      7.0, 8.0, 7.0, 17.5,
    ]
    widths.forEach((w, idx) => {
      ws.getColumn(idx + 1).width = w
    })

    ws.pageSetup.printArea = `A1:U${totRow}`

    const buffer = await workbook.xlsx.writeBuffer()
    const fileName = `Planilla_Asistencia_${nombreMes}_${gestion}_SIE_${meta.sie}.xlsx`

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Reportes y Planillas',
      accion: 'EXPORT_XLSX',
      descripcion: `Exportación oficial Excel de 21 columnas (${nombreMes} ${gestion}, filtro: ${tipo}, ${items.length} funcionarios, SIE ${meta.sie}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return res.status(200).send(Buffer.from(buffer))
  } catch (err) {
    return next(err)
  }
}

ReporteController.exportarPlanillaPdf = async (req, res, next) => {
  try {
    const { mes, gestion, nombreMes } = parsePeriodo(req.query)
    const tipo = parseTipo(req.query.tipo)

    const { items } = await Reporte.generarPlanillaMensual({ gestion, mes, tipo })
    const meta = Reporte.METADATOS_INSTITUCIONALES
    const totales = calcularTotalesPlanilla(items)

    const MM = 72 / 25.4
    const PAGE_W_MM = 330.0
    const PAGE_H_MM = 215.9
    const LEFT_MM = 9.0
    const TOP_MM = 6.0
    const BOTTOM_LIMIT_MM = PAGE_H_MM - 14.0

    // Anchos oficiales calibrados (total = 312 mm)
    const colWidthsMm = [
      6.5, 12.0, 10.0, 14.0, 18.0, 18.0, 23.0, 11.0, 18.0, 9.5, 11.5, 23.0, 12.5, 38.0, 11.0,
      11.0, 10.0, 10.0, 12.0, 10.0, 26.0,
    ]

    const headerTitles = [
      'N.°',
      'SERVICIO',
      'ITEM',
      'C.I.',
      'APELLIDO\nPATERNO',
      'APELLIDO\nMATERNO',
      'NOMBRES',
      'COD.\nCARGO',
      'FORMACIÓN',
      'CATEG.',
      'AÑOS DE\nSERVICIO',
      'ESPECIALIDAD',
      'NIVEL',
      'ASIGNATURA(S) QUE REGENTA /\nGRADO / PARALELO',
      'HORAS\nPAGAD.',
      'HORAS\nTRAB.',
      'DÍAS\nTRAB.',
      'FALTA',
      'PARO O\nHUELGA',
      'OTROS',
      'OBSERVACIONES',
    ]

    const doc = new PDFDocument({
      size: [PAGE_W_MM * MM, PAGE_H_MM * MM],
      margin: 0,
      bufferPages: true,
      info: {
        Title: `Planilla Mensual de Asistencia ${nombreMes} ${gestion} - SIE ${meta.sie}`,
        Author: 'BioCheck Sanjines',
      },
    })

    const chunks = []
    doc.on('data', (chunk) => chunks.push(chunk))
    const pdfReady = new Promise((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)
    })

    function dibujarTextoCelda(texto, xMm, yMm, wMm, hMm, opts = {}) {
      const {
        font = 'Helvetica',
        size = 5.4,
        align = 'center',
        padX = 0.7,
        lineBreak = false,
      } = opts
      const str = String(texto ?? '')
      if (!str) return

      doc.font(font).fontSize(size).fillColor('#000000')
      const textX = (xMm + padX) * MM
      const textW = Math.max(1, (wMm - padX * 2) * MM)

      if (lineBreak) {
        const textH = doc.heightOfString(str, { width: textW, align })
        const textY = yMm * MM + Math.max(0.5, (hMm * MM - textH) / 2)
        doc.save()
        doc.rect(xMm * MM, yMm * MM, wMm * MM, hMm * MM).clip()
        doc.text(str, textX, textY, { width: textW, height: hMm * MM, align })
        doc.restore()
      } else {
        const textY = yMm * MM + Math.max(0.5, (hMm * MM - size) / 2 - 0.3)
        doc.save()
        doc.rect(xMm * MM, yMm * MM, wMm * MM, hMm * MM).clip()
        doc.text(str, textX, textY, {
          width: textW,
          height: hMm * MM,
          lineBreak: false,
          ellipsis: true,
          align,
        })
        doc.restore()
      }
    }

    function dibujarEncabezadoInstitucional() {
      const rutaEscudo = buscarImagenInstitucional('escudo_circular_bolivia.png')
      if (rutaEscudo) {
        doc.image(rutaEscudo, (LEFT_MM + 1.0) * MM, (TOP_MM + 0.2) * MM, {
          fit: [13.0 * MM, 13.0 * MM],
        })
      }

      const rutaDistrital = buscarImagenInstitucional('direccion_distrital_edu_oruro.png')
      if (rutaDistrital) {
        doc.image(rutaDistrital, (LEFT_MM + 285.0) * MM, (TOP_MM + 0.2) * MM, {
          fit: [27.0 * MM, 11.4 * MM],
        })
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(8.8)
        .fillColor('#000000')
        .text(
          'PLANILLA DE ASISTENCIA MENSUAL DEL PERSONAL DOCENTE Y ADMINISTRATIVO DE UNIDAD o CENTRO EDUCATIVA/O',
          (LEFT_MM + 15.0) * MM,
          (TOP_MM + 0.8) * MM,
          { width: 258.0 * MM, align: 'center' },
        )

      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(
          `MES :   ${nombreMes.toUpperCase()}                 AÑO :   ${gestion}`,
          (LEFT_MM + 69.0) * MM,
          (TOP_MM + 5.3) * MM,
          { width: 140.0 * MM, align: 'center' },
        )

      // Metadatos institucionales en 3 columnas
      const col2X = LEFT_MM + 117.0
      const col3X = LEFT_MM + 207.0
      doc.font('Helvetica-Bold').fontSize(6.8)

      doc.text(
        `DEPARTAMENTO :  ${meta.departamento}          PROVINCIA :  ${meta.provincia}`,
        (LEFT_MM + 17.0) * MM,
        (TOP_MM + 9.8) * MM,
        { width: 98.0 * MM, lineBreak: false },
      )
      doc.text(
        `SECCIÓN MUNICIPAL : ${meta.seccion_municipal}     DISTRITO : ${meta.distrito}`,
        col2X * MM,
        (TOP_MM + 9.8) * MM,
        { width: 88.0 * MM, lineBreak: false },
      )
      doc.text(`LOCALIDAD :  ${meta.localidad}`, col3X * MM, (TOP_MM + 9.8) * MM, {
        width: 52.0 * MM,
        lineBreak: false,
      })

      doc.text(
        `NOMBRE DE UNIDAD EDUCATIVA :  ${meta.unidad_educativa}`,
        LEFT_MM * MM,
        (TOP_MM + 13.8) * MM,
        { width: 115.0 * MM, lineBreak: false },
      )
      doc.text(`NUCLEO/RED :  ${meta.nucleo_red}`, col2X * MM, (TOP_MM + 13.8) * MM, {
        width: 88.0 * MM,
        lineBreak: false,
      })
      doc.text(`TURNO :  ${meta.turno}`, col3X * MM, (TOP_MM + 13.8) * MM, {
        width: 52.0 * MM,
        lineBreak: false,
      })

      doc.text(
        `DIRECCIÓN DE LA UNIDAD EDUCATIVA :  ${meta.direccion}`,
        LEFT_MM * MM,
        (TOP_MM + 17.8) * MM,
        { width: 115.0 * MM, lineBreak: false },
      )
      doc.text(`TELÉFONO UE :  ${meta.telefono}`, col2X * MM, (TOP_MM + 17.8) * MM, {
        width: 88.0 * MM,
        lineBreak: false,
      })
      doc.text(`ZONA :  ${meta.zona}`, col3X * MM, (TOP_MM + 17.8) * MM, {
        width: 52.0 * MM,
        lineBreak: false,
      })

      // Bloque Codigo SIE oficial
      doc
        .font('Helvetica-Bold')
        .fontSize(7.0)
        .text('CÓDIGO\nSIE', (LEFT_MM + 270.0) * MM, (TOP_MM + 12.6) * MM, {
          width: 16.0 * MM,
          align: 'right',
        })
      doc
        .font('Helvetica-Bold')
        .fontSize(13.5)
        .text(meta.sie, (LEFT_MM + 286.0) * MM, (TOP_MM + 13.2) * MM, {
          width: 26.0 * MM,
          align: 'right',
        })

      return TOP_MM + 22.0
    }

    function dibujarCabeceraTabla(yMm) {
      let curX = LEFT_MM
      doc.lineWidth(0.5).strokeColor('#000000')

      for (let i = 0; i < colWidthsMm.length; i += 1) {
        const w = colWidthsMm[i]
        if (i >= 17 && i <= 19) {
          if (i === 17) {
            const descW = colWidthsMm[17] + colWidthsMm[18] + colWidthsMm[19]
            doc
              .rect(curX * MM, yMm * MM, descW * MM, 4.5 * MM)
              .fillAndStroke('#EFEFEF', '#000000')
            dibujarTextoCelda('DESCUENTOS', curX, yMm, descW, 4.5, {
              font: 'Helvetica-Bold',
              size: 5.4,
            })
          }
          doc
            .rect(curX * MM, (yMm + 4.5) * MM, w * MM, 5.5 * MM)
            .fillAndStroke('#EFEFEF', '#000000')
          dibujarTextoCelda(headerTitles[i], curX, yMm + 4.5, w, 5.5, {
            font: 'Helvetica-Bold',
            size: 4.9,
            lineBreak: true,
          })
        } else {
          doc
            .rect(curX * MM, yMm * MM, w * MM, 10.0 * MM)
            .fillAndStroke('#EFEFEF', '#000000')
          dibujarTextoCelda(headerTitles[i], curX, yMm, w, 10.0, {
            font: 'Helvetica-Bold',
            size: 5.3,
            lineBreak: true,
          })
        }
        curX += w
      }

      return yMm + 10.0
    }

    // Dibujar pagina 1
    let curY = dibujarEncabezadoInstitucional()
    curY = dibujarCabeceraTabla(curY)

    const ROW_H_MM = 4.2
    const totalFilas = Math.max(items.length, 35)
    const leftCols = new Set([4, 5, 6, 11, 13, 20])

    for (let idx = 0; idx < totalFilas; idx += 1) {
      if (curY + ROW_H_MM > BOTTOM_LIMIT_MM) {
        doc.addPage({ size: [PAGE_W_MM * MM, PAGE_H_MM * MM], margin: 0 })
        curY = dibujarCabeceraTabla(TOP_MM)
      }

      const item = items[idx] || null
      const valores = item
        ? [
            item.numero_correlativo,
            item.servicio,
            item.item_texto,
            item.ci,
            item.apellido_paterno,
            item.apellido_materno,
            item.nombres,
            item.cod_cargo,
            item.formacion_abreviada,
            item.categoria,
            item.anos_servicio,
            item.especialidad,
            item.nivel,
            item.asignatura_grado,
            item.horas_pagadas !== null ? item.horas_pagadas : '',
            item.horas_trabajadas !== null ? item.horas_trabajadas : '',
            item.dias_trabajados,
            item.descuento_falta > 0 ? item.descuento_falta : '',
            item.descuento_paro > 0 ? item.descuento_paro : '',
            item.descuento_otros > 0 ? item.descuento_otros : '',
            item.observaciones_reporte,
          ]
        : new Array(21).fill('')

      let curX = LEFT_MM
      doc.lineWidth(0.5).strokeColor('#000000')
      for (let c = 0; c < 21; c += 1) {
        const w = colWidthsMm[c]
        doc.rect(curX * MM, curY * MM, w * MM, ROW_H_MM * MM).stroke()
        if (valores[c] !== '' && valores[c] !== null && valores[c] !== undefined) {
          dibujarTextoCelda(valores[c], curX, curY, w, ROW_H_MM, {
            font: c === 0 ? 'Helvetica-Bold' : 'Helvetica',
            size: 5.3,
            align: leftCols.has(c) ? 'left' : 'center',
          })
        }
        curX += w
      }
      curY += ROW_H_MM
    }

    // Fila de Totales y Declaracion Jurada
    const SUM_H_MM = 5.5
    if (curY + SUM_H_MM > PAGE_H_MM - 5.0) {
      doc.addPage({ size: [PAGE_W_MM * MM, PAGE_H_MM * MM], margin: 0 })
      curY = TOP_MM
    }

    const xTotalH = LEFT_MM + colWidthsMm.slice(0, 13).reduce((a, b) => a + b, 0)
    const fechaEmisionTxt = formatearFechaEmisionBolivia(Reporte.obtenerFechaHoyBolivia())

    dibujarTextoCelda(
      'El presente documento es una Declaración Jurada la veracidad de la información llenada en el formulario.',
      LEFT_MM,
      curY + 0.4,
      115.0,
      SUM_H_MM,
      { font: 'Helvetica', size: 6.2, align: 'left', padX: 0 },
    )

    dibujarTextoCelda(
      `LUGAR: ORURO, ${fechaEmisionTxt}`,
      LEFT_MM + 116.0,
      curY + 0.4,
      xTotalH - (LEFT_MM + 117.0),
      SUM_H_MM,
      { font: 'Helvetica-Bold', size: 6.5, align: 'center', padX: 0 },
    )

    // Celdas con borde desde columna 13 (TOTAL HORAS) hasta 20
    let footX = xTotalH
    doc.lineWidth(0.5).strokeColor('#000000')
    for (let c = 13; c <= 20; c += 1) {
      const w = colWidthsMm[c]
      doc.rect(footX * MM, curY * MM, w * MM, SUM_H_MM * MM).stroke()
      if (c === 13) {
        dibujarTextoCelda('TOTAL HORAS', footX, curY, w, SUM_H_MM, {
          font: 'Helvetica-Bold',
          size: 6.3,
          align: 'right',
        })
      } else if (c === 14) {
        dibujarTextoCelda(totales.suma_horas_pagadas, footX, curY, w, SUM_H_MM, {
          font: 'Helvetica-Bold',
          size: 6.3,
          align: 'center',
        })
      } else if (c === 15) {
        dibujarTextoCelda(totales.suma_horas_trabajadas, footX, curY, w, SUM_H_MM, {
          font: 'Helvetica-Bold',
          size: 6.3,
          align: 'center',
        })
      }
      footX += w
    }

    doc.end()
    const pdfBuffer = await pdfReady
    const fileName = `Planilla_Asistencia_${nombreMes}_${gestion}_SIE_${meta.sie}.pdf`
    const disposicion = req.query.inline === '1' ? 'inline' : 'attachment'

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Reportes y Planillas',
      accion: 'EXPORT_PDF',
      descripcion: `Exportación oficial PDF Oficio de 21 columnas (${nombreMes} ${gestion}, filtro: ${tipo}, ${items.length} funcionarios, SIE ${meta.sie}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `${disposicion}; filename="${fileName}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return res.status(200).send(pdfBuffer)
  } catch (err) {
    return next(err)
  }
}

ReporteController.getExtracto = async (req, res, next) => {
  try {
    const idPersonal = parsePositiveInt(req.params.idPersonal)
    if (!idPersonal) {
      throw new AppError('El identificador de personal debe ser un entero positivo.', 400)
    }

    // RBAC: Docente solo puede consultar su propio extracto mensual
    if (
      req.user.nombre_rol === 'Docente' &&
      Number(req.user.id_personal) !== idPersonal
    ) {
      throw new AppError('No tiene permisos para consultar el extracto mensual de otro funcionario.', 403)
    }

    const { mes, gestion, nombreMes } = parsePeriodo(req.query)
    const funcionario = await Personal.getById(idPersonal)
    if (!funcionario) {
      throw new AppError('Funcionario no encontrado en la nómina.', 404)
    }

    const extracto = await Reporte.obtenerExtractoPersonal({ idPersonal, gestion, mes })

    return res.status(200).json({
      ok: true,
      metadatos: {
        sie: Reporte.METADATOS_INSTITUCIONALES.sie,
        unidad_educativa: Reporte.METADATOS_INSTITUCIONALES.unidad_educativa,
        mes,
        nombre_mes: nombreMes,
        gestion,
      },
      funcionario,
      resumen: {
        diasProgramados: extracto.diasProgramados,
        diasAsistidos: extracto.diasAsistidos,
        diasJustificados: extracto.diasJustificados,
        diasTrabajados: extracto.diasTrabajados,
        faltas: extracto.faltas,
        atrasos: extracto.atrasos,
        minutosAtraso: extracto.minutosAtraso,
        porcentaje: extracto.porcentaje,
      },
      data: extracto.registros,
    })
  } catch (err) {
    return next(err)
  }
}

ReporteController.getSemanal = async (req, res, next) => {
  try {
    const fecha = req.query.fecha
      ? validarFechaISO(req.query.fecha, 'fecha')
      : Reporte.obtenerFechaHoyBolivia()
    const tipo = parseTipo(req.query.tipo)
    const idPersonal =
      req.user.nombre_rol === 'Docente' ? Number(req.user.id_personal) : null

    const semanal = await Reporte.generarReporteSemanal({
      fecha,
      tipo,
      idPersonal,
    })

    const totales = calcularTotalesPlanilla(semanal.items)

    return res.status(200).json({
      ok: true,
      metadatos: {
        ...Reporte.METADATOS_INSTITUCIONALES,
        fecha_referencia: semanal.fechaReferencia,
        inicio_semana: semanal.inicioSemana,
        fin_semana: semanal.finSemana,
        dias_habiles_semana: semanal.diasHabilesSemana,
        tipo,
        fecha_emision: Reporte.obtenerFechaHoyBolivia(),
      },
      dias: semanal.dias,
      totales,
      data: semanal.items,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = ReporteController
