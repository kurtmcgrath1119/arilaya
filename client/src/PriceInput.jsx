import { useLayoutEffect, useRef } from 'react'

function formatPrice(value) {
  const text = String(value ?? '').replace(/,/g, '')
  if (text === '') return ''
  const [integerPart = '', ...decimalParts] = text.split('.')
  const digits = integerPart.replace(/\D/g, '')
  const integer = digits.replace(/^0+(?=\d)/, '') || (decimalParts.length ? '0' : '')
  const decimal = decimalParts.length ? decimalParts.join('').replace(/\D/g, '').slice(0, 2) : null
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimal === null ? '' : '.' + decimal)
}

function caretForFormatted(formatted, digitsBefore, afterDecimal, decimalDigitsBefore) {
  if (afterDecimal) {
    const dot = formatted.indexOf('.')
    if (dot === -1) return formatted.length
    if (decimalDigitsBefore === 0) return dot + 1
    let count = 0
    for (let index = dot + 1; index < formatted.length; index += 1) {
      if (/\d/.test(formatted[index])) count += 1
      if (count === decimalDigitsBefore) return index + 1
    }
    return formatted.length
  }
  if (digitsBefore === 0) return 0
  let count = 0
  for (let index = 0; index < formatted.length; index += 1) {
    if (/\d/.test(formatted[index])) count += 1
    if (count === digitsBefore) return index + 1
  }
  return formatted.length
}

export default function PriceInput({ value, onValueChange, ...props }) {
  const inputRef = useRef(null)
  const nextCaret = useRef(null)

  useLayoutEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = null
  }, [value])

  function handleChange(event) {
    const input = event.target
    const cursor = input.selectionStart ?? input.value.length
    const prefix = input.value.slice(0, cursor)
    const digitsBefore = prefix.replace(/\D/g, '').length
    const decimalIndex = prefix.indexOf('.')
    const afterDecimal = decimalIndex !== -1
    const decimalDigitsBefore = afterDecimal ? prefix.slice(decimalIndex + 1).replace(/\D/g, '').length : 0
    const formatted = formatPrice(input.value)
    nextCaret.current = caretForFormatted(formatted, digitsBefore, afterDecimal, decimalDigitsBefore)
    onValueChange(formatted.replace(/,/g, ''))
  }

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      value={formatPrice(value)}
      onChange={handleChange}
    />
  )
}
