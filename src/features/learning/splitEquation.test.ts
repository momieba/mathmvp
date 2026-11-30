import { splitAtEquals } from './splitEquation'

describe('splitAtEquals', () => {
  it('splits at the first top-level equals sign', () => {
    expect(splitAtEquals('3x - 9 = 0')).toEqual(['3x - 9', '= 0'])
    expect(splitAtEquals('a = b = c')).toEqual(['a', '= b = c'])
    expect(splitAtEquals('\\frac{x}{2} = 4')).toEqual(['\\frac{x}{2}', '= 4'])
  })

  it('ignores equals signs inside braces or parentheses', () => {
    expect(splitAtEquals('f(x=2)')).toBeNull()
    expect(splitAtEquals('\\text{a=b}')).toBeNull()
    expect(splitAtEquals('\\left(a=b\\right) = 1')).toEqual(['\\left(a=b\\right)', '= 1'])
  })

  it('gives up where alignment is not safe', () => {
    expect(splitAtEquals('x + 1')).toBeNull()
    expect(splitAtEquals('= 5')).toBeNull()
    expect(splitAtEquals('a := 5')).toBeNull()
    expect(splitAtEquals('\\begin{aligned}a&=1\\end{aligned}')).toBeNull()
    expect(splitAtEquals('a = 1 \\\\ b = 2')).toBeNull()
  })
})
