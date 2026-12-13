# ε-δ 定义

用“任意小的误差”换取“足够近的输入”，把极限说清楚。

## 定义

$\lim_{x\to a} f(x)=L$ 是指：对任意 $\varepsilon>0$，存在 $\delta>0$，使得只要 $0<|x-a|<\delta$，就有

$$
|f(x)-L|<\varepsilon.
$$

> [!note] 量词顺序
> $\varepsilon$ 先给，$\delta$ 后找。$\delta$ 可以依赖 $\varepsilon$，但不能依赖具体的 $x$。

## 例子

证明 $\lim_{x\to 3}(2x+1)=7$。

给定 $\varepsilon>0$，取 $\delta=\varepsilon/2$。当 $0<|x-3|<\delta$ 时，

$$
|(2x+1)-7|=2|x-3|<2\delta=\varepsilon.
$$

## 为什么需要它

[[极限]] 的直观说法依赖“无限接近”这种日常语言；ε-δ 把它变成可检验的命题，也让 [[连续性]]、[[导数]] 的定义有了共同基础。
