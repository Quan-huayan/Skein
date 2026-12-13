# 链式法则

复合函数求导：外层导数乘内层导数。

## 一元形式

若 $y=f(u)$、$u=g(x)$，则

$$
\frac{dy}{dx}=\frac{dy}{du}\cdot\frac{du}{dx}=f'(g(x))\,g'(x).
$$

## 例子

$$
\frac{d}{dx}\sin(x^2)=\cos(x^2)\cdot 2x.
$$

## 多元形式

若 $z=f(x,y)$，而 $x=x(t)$、$y=y(t)$，则

$$
\frac{dz}{dt}=\frac{\partial f}{\partial x}\frac{dx}{dt}
+\frac{\partial f}{\partial y}\frac{dy}{dt}.
$$

## 为什么重要

链式法则让 [[导数]] 能处理嵌套结构：从简单函数的导数出发，逐层乘出复杂函数的导数。它是隐函数求导、相关变化率和 [[微分方程]] 换元的基础。
